# API

All endpoints are read-only `GET` requests under `/api` and return JSON. Errors have the shape
`{ "error": "<code>", "message": "<text>" }`.

## Filters

`/events` and `/events/match` accept these query parameters:

| Parameter  | Example              | Notes                                                                 |
| ---------- | -------------------- | --------------------------------------------------------------------- |
| `q`        | `cessna bourke`      | Every token must match, and each token matches as a prefix            |
| `kinds`    | `accident,hijacking` | `accident`, `incident`, `hijacking`, `attack`, `combat_loss`, `other` |
| `outcome`  | `fatal`              | `fatal`, `non_fatal`, `unknown`                                       |
| `yearFrom` | `1950`               | Inclusive                                                             |
| `yearTo`   | `1979`               | Inclusive                                                             |

## Endpoints

### `GET /api/points`

Every mapped event in columnar form (`PointsPayload` in `packages/shared`). The response is served
pre-compressed with an `ETag` and supports `If-None-Match`.

### `GET /api/stats`

Totals, the year range, event counts per source, and the dataset version.

### `GET /api/events`

A page of event summaries, newest first. Parameters: the filters above plus `limit` (1–200, default 60) and
`cursor` (the `nextCursor` from the previous page).

```json
{
  "items": [{ "id": 29754, "title": "…", "occurredOn": "1966-06-03", "kind": "accident", "…": "…" }],
  "total": 1,
  "nextCursor": null
}
```

### `GET /api/events/match`

The ids of mapped events that match the filters. The client uses it to apply a text search to the globe.

### `GET /api/events/:id`

The full record: location and precision, heading and its basis, route, summary, every contributing source with
its match score, and the confidence score.

### `GET /api/health`

Returns `200 {"status":"ok"}` when the database is reachable, and `503` otherwise.
