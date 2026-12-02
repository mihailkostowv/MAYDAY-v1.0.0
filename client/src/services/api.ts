import type {
  ApiError,
  ArchiveStats,
  EventDetail,
  EventFilters,
  EventListResponse,
  EventMatchResponse,
  PointsPayload,
} from '@mayday/shared';
import { appConfig } from '../config';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

type QueryValue = string | number | undefined | null;

function buildUrl(path: string, query: Record<string, QueryValue> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const search = params.toString();
  return `${appConfig.apiBaseUrl}/api${path}${search ? `?${search}` : ''}`;
}

async function request<T>(path: string, query?: Record<string, QueryValue>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(buildUrl(path, query), { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) {
    const body: Partial<ApiError> = await response.json().catch(() => ({}));
    throw new ApiRequestError(response.status, body.error ?? 'http_error', body.message ?? response.statusText);
  }
  return (await response.json()) as T;
}

export function filtersToQuery(filters: EventFilters): Record<string, QueryValue> {
  return {
    q: filters.q,
    kinds: filters.kinds && filters.kinds.length > 0 ? filters.kinds.join(',') : undefined,
    outcome: filters.outcome,
    yearFrom: filters.yearFrom,
    yearTo: filters.yearTo,
  };
}

export const api = {
  stats: (signal?: AbortSignal) => request<ArchiveStats>('/stats', undefined, signal),
  points: (signal?: AbortSignal) => request<PointsPayload>('/points', undefined, signal),
  events: (filters: EventFilters, cursor: string | null, limit: number, signal?: AbortSignal) =>
    request<EventListResponse>('/events', { ...filtersToQuery(filters), cursor, limit }, signal),
  match: (filters: EventFilters, signal?: AbortSignal) =>
    request<EventMatchResponse>('/events/match', filtersToQuery(filters), signal),
  event: (id: number, signal?: AbortSignal) => request<EventDetail>(`/events/${id}`, undefined, signal),
};
