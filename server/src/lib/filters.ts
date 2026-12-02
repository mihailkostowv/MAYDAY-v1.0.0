import { ARCHIVE_START_YEAR, EVENT_KINDS, OUTCOMES, type EventFilters } from '@mayday/shared';
import { z } from 'zod';
import { toPrefixTsQuery } from './search';

const kindList = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.enum(EVENT_KINDS)).max(EVENT_KINDS.length));

const year = z.coerce.number().int().min(ARCHIVE_START_YEAR).max(2100);

export const filterQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    kinds: kindList.optional(),
    outcome: z.enum(OUTCOMES).optional(),
    yearFrom: year.optional(),
    yearTo: year.optional(),
  })
  .refine((value) => value.yearFrom === undefined || value.yearTo === undefined || value.yearFrom <= value.yearTo, {
    message: 'yearFrom must not be after yearTo',
    path: ['yearFrom'],
  });

export const listQuerySchema = z.intersection(
  filterQuerySchema,
  z.object({
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(60),
  }),
);

export interface SqlFragment {
  clauses: string[];
  params: unknown[];
}

/** Translates validated filters into parameterised predicates for the `events` table aliased as `e`. */
export function buildFilterSql(filters: EventFilters, params: unknown[] = []): SqlFragment {
  const clauses: string[] = [];
  const bind = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };

  const tsQuery = filters.q ? toPrefixTsQuery(filters.q) : null;
  if (tsQuery) clauses.push(`e.search_document @@ to_tsquery('simple', ${bind(tsQuery)})`);
  if (filters.kinds && filters.kinds.length > 0 && filters.kinds.length < EVENT_KINDS.length) {
    clauses.push(`e.kind = ANY(${bind(filters.kinds)}::text[])`);
  }
  if (filters.outcome) clauses.push(`e.outcome = ${bind(filters.outcome)}`);
  if (filters.yearFrom !== undefined) clauses.push(`e.occurred_on >= make_date(${bind(filters.yearFrom)}::int, 1, 1)`);
  if (filters.yearTo !== undefined) clauses.push(`e.occurred_on < make_date(${bind(filters.yearTo + 1)}::int, 1, 1)`);

  return { clauses, params };
}

export function whereClause(clauses: string[]): string {
  return clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
}
