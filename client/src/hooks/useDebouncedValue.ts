import { useEffect, useState } from 'react';

export function useDebouncedValue<T>(value: T, delayMs: number, isEqual: (a: T, b: T) => boolean = Object.is): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (isEqual(value, debounced)) return undefined;
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs, debounced, isEqual]);

  return debounced;
}

export const tupleEqual = <T extends readonly unknown[]>(a: T, b: T) =>
  a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
