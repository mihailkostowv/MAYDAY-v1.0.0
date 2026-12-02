const SMALL_WORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'de',
  'del',
  'des',
  'du',
  'for',
  'in',
  'la',
  'le',
  'of',
  'on',
  'the',
  'to',
]);

export function clean(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (text === '' || /^(n\/?a|null|none|unknown|unk|-+|\?+)$/i.test(text)) return null;
  return text;
}

export function toInteger(value: unknown): number | null {
  const text = clean(value);
  if (text === null) return null;
  const number = Number(text.replace(/[,\s]/g, ''));
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.round(number);
}

export function toFloat(value: unknown): number | null {
  const text = clean(value);
  if (text === null) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

/** Title-cases words written in all capitals while leaving codes and mixed-case words intact. */
export function titleCase(value: string | null): string | null {
  if (!value) return null;
  return value
    .toLowerCase()
    .split(' ')
    .map((word, index) => {
      if (index > 0 && SMALL_WORDS.has(word)) return word;
      if (/\d/.test(word)) return word.toUpperCase();
      return word.replace(
        /(^|[-'(/])(\p{L})/gu,
        (_match, prefix: string, letter: string) => prefix + letter.toUpperCase(),
      );
    })
    .join(' ');
}

export function smartCase(value: string | null): string | null {
  if (!value) return null;
  return value === value.toUpperCase() ? titleCase(value) : value;
}

export function truncate(value: string | null, maxLength: number): string | null {
  if (!value || value.length <= maxLength) return value;
  const cut = value.slice(0, maxLength);
  const boundary = cut.lastIndexOf('. ');
  return boundary > maxLength * 0.5 ? cut.slice(0, boundary + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}
