import { describe, expect, it } from 'vitest';
import {
  decideMatch,
  MERGE_THRESHOLD,
  operatorSimilarity,
  scoreMatch,
  type MatchCandidate,
  type MatchSubject,
} from '../src/ingest/dedupe/matcher';

const base: MatchSubject = {
  occurredOn: '1966-06-03',
  datePrecision: 'day',
  kind: 'accident',
  lon: 1.1932,
  lat: 52.7025,
  countryCode: 'GB',
  registration: 'G-ARPY',
  aircraftFamily: 'bae-121',
  operator: 'Hawker Siddeley Aviation',
  flightNumber: null,
  fatalities: 4,
};

const candidate = (overrides: Partial<MatchCandidate> = {}): MatchCandidate => ({ ...base, eventId: 1, ...overrides });

describe('scoreMatch', () => {
  it('merges records that agree on registration, date and position', () => {
    const result = scoreMatch(base, candidate());
    expect(result.score).toBeGreaterThanOrEqual(MERGE_THRESHOLD);
    expect(result.reasons.some((reason) => reason.includes('registration match'))).toBe(true);
  });

  it('accepts a matching registration with notation differences', () => {
    const result = scoreMatch({ ...base, registration: 'GARPY' }, candidate());
    expect(result.reasons.some((reason) => reason.includes('registration match'))).toBe(true);
  });

  it('penalises conflicting registrations even on the same day and place', () => {
    const result = scoreMatch(base, candidate({ registration: 'G-ABCD' }));
    expect(result.score).toBeLessThan(MERGE_THRESHOLD);
  });

  it('rejects candidates outside the date window', () => {
    const result = scoreMatch(base, candidate({ occurredOn: '1966-06-10' }));
    expect(result.score).toBe(0);
  });

  it('widens the date window for month-precision records', () => {
    const result = scoreMatch({ ...base, occurredOn: '1966-06-01', datePrecision: 'month' }, candidate());
    expect(result.score).toBeGreaterThan(0);
  });

  it('matches unregistered records on proximity, type and fatalities', () => {
    const subject: MatchSubject = { ...base, registration: null, operator: null, lon: 1.2, lat: 52.71 };
    const result = scoreMatch(subject, candidate({ registration: null }));
    expect(result.score).toBeGreaterThanOrEqual(MERGE_THRESHOLD);
  });

  it('keeps distant occurrences on the same day apart', () => {
    const subject: MatchSubject = { ...base, registration: null, lon: -73.78, lat: 40.64, countryCode: 'US' };
    const result = scoreMatch(subject, candidate({ registration: null }));
    expect(result.score).toBeLessThan(MERGE_THRESHOLD);
  });
});

describe('decideMatch', () => {
  it('creates a new event when there are no candidates', () => {
    expect(decideMatch(base, []).action).toBe('create');
  });

  it('picks the highest scoring candidate', () => {
    const decision = decideMatch(base, [
      candidate({ eventId: 7, registration: 'G-ZZZZ', lon: 10, lat: 45 }),
      candidate({ eventId: 9 }),
    ]);
    expect(decision.action).toBe('merge');
    if (decision.action === 'merge') expect(decision.candidate.eventId).toBe(9);
  });

  it('flags borderline matches for review instead of merging', () => {
    const subject: MatchSubject = {
      ...base,
      registration: null,
      operator: null,
      fatalities: null,
      lon: 1.5,
      lat: 52.9,
    };
    const decision = decideMatch(subject, [candidate({ registration: null, fatalities: null })]);
    expect(decision.action).toBe('review');
  });
});

describe('operatorSimilarity', () => {
  it('ignores generic airline words', () => {
    expect(operatorSimilarity('British European Airways', 'BEA British European')).toBeGreaterThanOrEqual(0.6);
    expect(operatorSimilarity('Air France', 'Air India')).toBeLessThan(0.6);
  });
});
