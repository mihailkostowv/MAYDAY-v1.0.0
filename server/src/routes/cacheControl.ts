/**
 * Builds a Cache-Control value. A zero max-age makes clients revalidate every time, which
 * the desktop app uses because its archive changes locally after each import.
 */
export function cacheControl(maxAge: number, multiplier = 1): string {
  if (maxAge === 0) return 'no-cache';
  const seconds = maxAge * multiplier;
  return `public, max-age=${seconds}, stale-while-revalidate=${seconds * 10}`;
}
