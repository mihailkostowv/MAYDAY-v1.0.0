import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { EventFilters } from '@mayday/shared';
import { useMemo, useRef } from 'react';
import {
  buildPointsIndex,
  filterPoints,
  type FilteredPoints,
  type PointFilter,
  type PointsIndex,
} from '../lib/pointsIndex';
import { api } from '../services/api';

const PAGE_SIZE = 60;

export function useStats() {
  return useQuery({ queryKey: ['stats'], queryFn: ({ signal }) => api.stats(signal), staleTime: 5 * 60_000 });
}

export function usePointsIndex() {
  return useQuery({
    queryKey: ['points'],
    queryFn: async ({ signal }) => buildPointsIndex(await api.points(signal)),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });
}

/** Ids of mapped events matching the free-text query, or `null` when no query is active. */
export function useSearchMatches(query: string) {
  const result = useQuery({
    queryKey: ['match', query],
    queryFn: ({ signal }) => api.match({ q: query }, signal),
    enabled: query.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: (previous) => previous,
  });
  const ids = useMemo(() => (result.data && query ? new Set(result.data.ids) : null), [result.data, query]);
  return { ids, isFetching: result.isFetching };
}

/**
 * Applies structured filters to the points index on the main thread (a single pass over
 * typed arrays). While a new text query is still in flight the previous result is held so
 * the globe never flashes the unfiltered dataset.
 */
export function useFilteredPoints(
  index: PointsIndex | undefined,
  filter: Omit<PointFilter, 'allowedIds'>,
  allowedIds: ReadonlySet<number> | null,
  hold: boolean,
): FilteredPoints | null {
  const { kinds, outcome, yearFrom, yearTo } = filter;
  const previous = useRef<FilteredPoints | null>(null);
  const result = useMemo(() => {
    if (!index) return null;
    if (hold && previous.current) return previous.current;
    return filterPoints(index, { kinds, outcome, yearFrom, yearTo, allowedIds });
  }, [index, kinds, outcome, yearFrom, yearTo, allowedIds, hold]);
  previous.current = result;
  return result;
}

export function useEventList(filters: EventFilters) {
  return useInfiniteQuery({
    queryKey: ['events', filters],
    queryFn: ({ pageParam, signal }) => api.events(filters, pageParam, PAGE_SIZE, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
}

export function useEventDetail(id: number | null) {
  return useQuery({
    queryKey: ['event', id],
    queryFn: ({ signal }) => api.event(id!, signal),
    enabled: id !== null,
    staleTime: 5 * 60_000,
  });
}
