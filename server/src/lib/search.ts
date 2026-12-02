const TOKEN_PATTERN = /[\p{L}\p{N}]+/gu;
const MAX_TOKENS = 8;

function fold(input: string): string {
  return input.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function tokenize(input: string): string[] {
  return fold(input).match(TOKEN_PATTERN) ?? [];
}

/**
 * Builds a prefix-matching `to_tsquery('simple', ...)` expression from free text.
 * Every token must match and each token is a prefix, so results update naturally
 * while the user is still typing ("cess 150" matches "Cessna 150M").
 */
export function toPrefixTsQuery(input: string): string | null {
  const tokens = tokenize(input).slice(0, MAX_TOKENS);
  if (tokens.length === 0) return null;
  return tokens.map((token) => `${token}:*`).join(' & ');
}

/**
 * Produces the text indexed into `events.search_document`. Registrations and flight
 * numbers are indexed both whole ("vhuwr") and split ("vh", "uwr") so either form matches.
 */
export function buildSearchText(
  parts: Array<string | null | undefined>,
  compactParts: Array<string | null | undefined>,
): string {
  const words = parts.flatMap((part) => (part ? tokenize(part) : []));
  const compact = compactParts.flatMap((part) => (part ? [tokenize(part).join('')] : [])).filter(Boolean);
  return [...words, ...compact].join(' ');
}
