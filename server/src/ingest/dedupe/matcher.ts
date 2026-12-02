import type { DatePrecision, EventKind } from '@mayday/shared';
import { haversineKm } from '../../lib/geo';
import { dayDifference, matchWindowDays } from '../normalize/date';
import { registrationKey } from '../normalize/identifiers';

export interface MatchSubject {
  occurredOn: string;
  datePrecision: DatePrecision;
  kind: EventKind;
  lon: number | null;
  lat: number | null;
  countryCode: string | null;
  registration: string | null;
  aircraftFamily: string | null;
  operator: string | null;
  flightNumber: string | null;
  fatalities: number | null;
}

export interface MatchCandidate extends MatchSubject {
  eventId: number;
}

export interface MatchResult {
  score: number;
  reasons: string[];
}

export const MERGE_THRESHOLD = 0.65;
export const REVIEW_THRESHOLD = 0.45;

const STOP_WORDS = new Set([
  'air',
  'airlines',
  'airline',
  'airways',
  'aviation',
  'inc',
  'ltd',
  'llc',
  'co',
  'corp',
  'the',
  'sa',
  'ag',
]);

function operatorTokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 1 && !STOP_WORDS.has(token)),
  );
}

export function operatorSimilarity(a: string, b: string): number {
  const left = operatorTokens(a);
  const right = operatorTokens(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / Math.min(left.size, right.size);
}

/**
 * Scores how likely a normalised source record describes the same occurrence as an
 * existing canonical event. Each signal adds or removes weight; the reasons list is
 * persisted alongside merge decisions so they can be audited later.
 */
export function scoreMatch(subject: MatchSubject, candidate: MatchCandidate): MatchResult {
  const reasons: string[] = [];
  let score = 0;
  const add = (weight: number, reason: string) => {
    score += weight;
    reasons.push(`${weight >= 0 ? '+' : ''}${weight.toFixed(2)} ${reason}`);
  };

  const days = dayDifference(subject.occurredOn, candidate.occurredOn);
  const coarse = subject.datePrecision !== 'day' || candidate.datePrecision !== 'day';
  const window = Math.max(matchWindowDays(subject.datePrecision), matchWindowDays(candidate.datePrecision));
  if (days > window) return { score: 0, reasons: [`date gap ${days}d exceeds ${window}d window`] };
  if (coarse) add(0.08, 'date within imprecise window');
  else if (days === 0) add(0.3, 'same date');
  else if (days === 1) add(0.15, 'date off by one day');
  else add(0.05, `date off by ${days} days`);

  const subjectReg = registrationKey(subject.registration);
  const candidateReg = registrationKey(candidate.registration);
  if (subjectReg && candidateReg) {
    if (subjectReg === candidateReg) add(0.45, 'registration match');
    else add(-0.5, 'registration mismatch');
  }

  if (subject.flightNumber && candidate.flightNumber) {
    if (subject.flightNumber === candidate.flightNumber) add(0.35, 'flight number match');
    else add(-0.2, 'flight number mismatch');
  }

  if (subject.lon !== null && subject.lat !== null && candidate.lon !== null && candidate.lat !== null) {
    const distance = haversineKm(subject as { lon: number; lat: number }, candidate as { lon: number; lat: number });
    if (distance < 5) add(0.25, `${distance.toFixed(1)} km apart`);
    else if (distance < 25) add(0.18, `${distance.toFixed(0)} km apart`);
    else if (distance < 100) add(0.08, `${distance.toFixed(0)} km apart`);
    else if (distance > 300) add(-0.35, `${distance.toFixed(0)} km apart`);
  } else if (subject.countryCode && candidate.countryCode) {
    if (subject.countryCode === candidate.countryCode) add(0.08, 'same country');
    else add(-0.25, 'different country');
  }

  if (subject.aircraftFamily && candidate.aircraftFamily) {
    if (subject.aircraftFamily === candidate.aircraftFamily) add(0.12, 'same aircraft family');
    else if (subject.aircraftFamily.split('-')[0] === candidate.aircraftFamily.split('-')[0])
      add(0.02, 'same manufacturer');
    else add(-0.15, 'different aircraft family');
  }

  if (subject.operator && candidate.operator) {
    const similarity = operatorSimilarity(subject.operator, candidate.operator);
    if (similarity >= 0.6) add(0.1, 'operator match');
  }

  if (subject.fatalities !== null && candidate.fatalities !== null) {
    const difference = Math.abs(subject.fatalities - candidate.fatalities);
    const largest = Math.max(subject.fatalities, candidate.fatalities);
    if (difference === 0) add(subject.fatalities > 0 ? 0.12 : 0.04, 'same fatality count');
    else if (difference <= 2 || difference <= largest * 0.1) add(0.05, 'similar fatality count');
    else if (difference > Math.max(5, largest * 0.3)) add(-0.15, 'fatality counts disagree');
  }

  return { score: Math.round(score * 1000) / 1000, reasons };
}

export type MatchDecision =
  | { action: 'merge'; candidate: MatchCandidate; result: MatchResult }
  | { action: 'review'; candidate: MatchCandidate; result: MatchResult }
  | { action: 'create' };

export function decideMatch(subject: MatchSubject, candidates: MatchCandidate[]): MatchDecision {
  let best: { candidate: MatchCandidate; result: MatchResult } | null = null;
  for (const candidate of candidates) {
    const result = scoreMatch(subject, candidate);
    if (!best || result.score > best.result.score) best = { candidate, result };
  }
  if (!best) return { action: 'create' };
  if (best.result.score >= MERGE_THRESHOLD) return { action: 'merge', ...best };
  if (best.result.score >= REVIEW_THRESHOLD) return { action: 'review', ...best };
  return { action: 'create' };
}
