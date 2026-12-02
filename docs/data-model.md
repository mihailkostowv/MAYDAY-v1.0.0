# Data model and deduplication

## Tables

| Table            | Purpose                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| `sources`        | Every data provider, with a `reliability` rank (0–5) that drives field resolution.              |
| `ingest_runs`    | One row per ingest invocation, with counters and the failure message if it failed.              |
| `source_records` | One row per record per source: the raw payload (`jsonb`), a checksum and normalised columns.    |
| `events`         | Canonical occurrences, rebuilt from their linked source records. The API reads only this table. |
| `dedupe_reviews` | Borderline matches held back for a human decision, with the score and the reasons for it.       |
| `merge_log`      | Audit trail of every create, merge and relink decision.                                         |
| `airports`       | OurAirports reference data used to geocode departure and destination codes.                     |

All positions are `geography(Point, 4326)` with GiST indexes. Search uses a `tsvector` column with a GIN index,
plus a trigram index on titles.

## Source reliability

| Rank | Category  | Sources                                   |
| ---- | --------- | ----------------------------------------- |
| 5    | official  | NTSB, AAIB, BEA, TSB Canada, ATSB         |
| 4    | curated   | Aviation Safety Network (licensed export) |
| 3    | community | Wikidata                                  |
| 0    | synthetic | Generated load-test data                  |

## Ingest pipeline

```
adapter.read()  ──▶  adapter.normalize()  ──▶  airport enrichment  ──▶  upsert source_record
                                                                              │
                                     unchanged checksum? ◀───────────────────┤ skip
                                                                              ▼
                                                       candidate query (date window, 400 km, registration)
                                                                              ▼
                                                                scoreMatch() for each candidate
                                                                              ▼
                                              ≥ 0.65 merge  ·  0.45–0.65 new event + review  ·  < 0.45 new event
                                                                              ▼
                                                        resolveCanonical() for every touched event
```

Records are processed in transactions of 250. Re-running an import is idempotent: a record whose normalised
content has not changed (same SHA-256 checksum) is skipped without touching its event.

Before matching, each batch is enriched: airport codes are geocoded, missing aircraft details are filled
from the aircraft registry, and ICAO flight designators are rewritten to IATA form.

### Candidate selection

A record is compared against events that:

- fall inside the date window, which is ±2 days for day precision, ±31 days for month precision and ±366
  days for year precision
- are within 400 km, share the registration, or have no position
- do not already hold a record from the same source, because each source is treated as internally unique

### Match scoring

| Signal                                          | Weight                                     |
| ----------------------------------------------- | ------------------------------------------ |
| Same date / ±1 day / ±2 days                    | +0.30 / +0.15 / +0.05 (+0.08 if imprecise) |
| Registration equal / different                  | +0.45 / −0.50                              |
| Flight number equal / different                 | +0.35 / −0.20                              |
| Distance < 5 / 25 / 100 km                      | +0.25 / +0.18 / +0.08                      |
| Distance > 300 km                               | −0.35                                      |
| Same / different country (no coordinates)       | +0.08 / −0.25                              |
| Same aircraft family / manufacturer / different | +0.12 / +0.02 / −0.15                      |
| Operator token overlap ≥ 60 %                   | +0.10                                      |
| Fatalities equal / close / far apart            | +0.12 (0.04 if zero) / +0.05 / −0.15       |

Registrations are compared without punctuation (`G-ARPI` = `GARPI`). Aircraft families collapse variants
and ICAO designators, so `Boeing 737-8AS` = `B738` = `boeing-737`. Every decision stores its reasons, for
example `["+0.30 same date", "+0.45 registration match", "+0.25 1.5 km apart"]`.

### Cross-reference sweep

Ingest-time matching depends on arrival order and on the fields known at that moment. After each import,
`crossReferenceEvents` runs a set-based self-join in PostGIS over the events the run touched. It finds pairs
from disjoint sources that are within two days of each other and share a registration key or flight number,
or lie within 75 km:

```sql
WITH touched AS (SELECT … FROM events WHERE updated_at >= $since)
SELECT DISTINCT LEAST(t.id, e.id), GREATEST(t.id, e.id)
FROM touched t
JOIN events e ON e.occurred_on BETWEEN t.occurred_on - 2 AND t.occurred_on + 2
 AND (t.registration_key = e.registration_key
      OR t.flight_number = e.flight_number
      OR ST_DWithin(t.geom, e.geom, 75000))
WHERE NOT EXISTS (/* the two events share a source */)
```

Each pair is scored with the same model. Confident pairs are merged into the event backed by the more
reliable source: records are relinked, the merge is logged with `merged_into`, and the surviving event is
re-resolved. Borderline pairs go to `dedupe_reviews`. `registration_key` is a generated, indexed column, so
`G-ARPI`, `GARPI` and `g arpi` join directly.

### Field resolution

`resolveCanonical` rebuilds an event from all of its records:

- **Most fields** come from the most reliable source that supplies a value, and the earliest retrieval wins ties.
- **Title**: a curated title (an official report title, an ASN title or a Wikidata label) is preferred.
  Otherwise one is generated, such as `VH-UWR accident near Bourke`.
- **Date**: the most precise date is used, then the most reliable.
- **Position**: the most precise position is used (`exact` > `approximate` > `locality` > `country`),
  then the most reliable.
- **Kind**: a specific kind (hijacking, attack or combat loss) reported by a source of reliability 3 or more
  overrides a generic "accident".
- **Route**: the first record with a geocoded departure point. Routes shorter than 5 km are dropped.
- **Heading**: a reported heading if any source has one. Otherwise it is the great-circle arrival bearing
  from the departure point, with `heading_basis = 'route'` so the UI can say it is an estimate.
- **Confidence** = 0.55 × top reliability + 0.25 × corroboration (up to 4 sources) + 0.20 × position precision.
