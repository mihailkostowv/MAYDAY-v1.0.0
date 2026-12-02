import type { EventFilters } from '@mayday/shared';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DEFAULT_YEARS, useExplorerStore } from '../state/explorerStore';
import { tupleEqual, useDebouncedValue } from './useDebouncedValue';

const SEARCH_DEBOUNCE_MS = 220;
const RANGE_DEBOUNCE_MS = 90;

/**
 * Produces the debounced filter state consumed by the API and the map. Text input and
 * slider drags settle before any request or GPU upload happens; discrete controls such
 * as chips apply immediately.
 */
export function useExplorerFilters() {
  const { query, kinds, outcome, years } = useExplorerStore(
    useShallow((state) => ({ query: state.query, kinds: state.kinds, outcome: state.outcome, years: state.years })),
  );
  const debouncedQuery = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const debouncedYears = useDebouncedValue(years, RANGE_DEBOUNCE_MS, tupleEqual);

  const apiFilters = useMemo<EventFilters>(() => {
    const filters: EventFilters = {};
    if (debouncedQuery) filters.q = debouncedQuery;
    if (kinds.length > 0) filters.kinds = [...kinds].sort();
    if (outcome) filters.outcome = outcome;
    if (debouncedYears[0] !== DEFAULT_YEARS[0]) filters.yearFrom = debouncedYears[0];
    if (debouncedYears[1] !== DEFAULT_YEARS[1]) filters.yearTo = debouncedYears[1];
    return filters;
  }, [debouncedQuery, kinds, outcome, debouncedYears]);

  const pointFilter = useMemo(
    () => ({ kinds, outcome, yearFrom: debouncedYears[0], yearTo: debouncedYears[1] }),
    [kinds, outcome, debouncedYears],
  );

  return { apiFilters, pointFilter, debouncedQuery, isSettling: debouncedQuery !== query.trim() };
}
