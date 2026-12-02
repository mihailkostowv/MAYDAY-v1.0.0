import type { EventKind, Outcome } from '@mayday/shared';

export function outcomeFromFatalities(fatalities: number | null): Outcome {
  if (fatalities === null) return 'unknown';
  return fatalities > 0 ? 'fatal' : 'non_fatal';
}

const KIND_KEYWORDS: Array<[RegExp, EventKind]> = [
  [/hijack/i, 'hijacking'],
  [/shoot[- ]?down|shot down|surface-to-air|air-to-air|combat|anti-aircraft|flak/i, 'combat_loss'],
  [/bomb|sabotage|terror|attack|missile strike|criminal/i, 'attack'],
  [/incident/i, 'incident'],
  [/accident|crash|disaster|collision|ditching/i, 'accident'],
];

/** Classifies free-text descriptions (class labels, occurrence types) into an event kind. */
export function classifyKind(...texts: Array<string | null | undefined>): EventKind | null {
  const haystack = texts.filter(Boolean).join(' ');
  if (!haystack) return null;
  for (const [pattern, kind] of KIND_KEYWORDS) {
    if (pattern.test(haystack)) return kind;
  }
  return null;
}

export const GENERIC_KINDS: ReadonlySet<EventKind> = new Set<EventKind>(['accident', 'incident', 'other']);
