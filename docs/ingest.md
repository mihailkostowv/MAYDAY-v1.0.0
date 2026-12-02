# Ingesting data

## Automatic sync

No API keys or manual steps are needed. One command builds the whole archive from every free source, in
dependency order: airports, the OpenSky aircraft registry, Wikidata, Wikipedia summaries, and both NTSB
archives:

```bash
npm run data:sync
npm run ingest -- sync wikidata,ntsb
```

A failing source is reported and skipped, so the others still sync. Network errors name the host and the
underlying cause.

The API server can keep the archive current on its own. Set `AUTO_SYNC`:

| Value    | Behaviour                                                                       |
| -------- | ------------------------------------------------------------------------------- |
| `off`    | Never syncs (default for local development)                                     |
| `empty`  | Builds the archive once if it holds no events, and retries hourly until it does |
| `weekly` | As `empty`, then re-syncs Wikidata and NTSB weekly and the registry monthly     |
| `daily`  | As `weekly`, but checks daily                                                   |

The Docker Compose setup uses `weekly`. Syncs are coordinated through a lease row in `archive_meta`, so
several API instances never sync at the same time. The time of each source's last successful sync is
recorded in `archive_meta` under `sync:<source>`.

## Prebuilt archive snapshot

The desktop installer ships a complete, prebuilt database. `npm run data:snapshot` runs the full sync into
an embedded PGlite database, removes the bulky registry table and raw payloads, vacuums it, and writes
`desktop/snapshot/archive.tar.gz`:

```bash
npm run data:snapshot -- --min-events 5000
```

The build fails if the result holds fewer events than `--min-events`, so a network outage can never ship
an empty archive. The Desktop workflow builds the snapshot on every release tag and every week.

## Individual sources

Every import also runs on its own through `npm run ingest -- <command>`. Run `npm run ingest -- help`
for the full list.

Load the airport reference data first, so departure and destination codes can be geocoded:

```bash
curl -LO https://davidmegginson.github.io/ourairports-data/airports.csv
npm run ingest -- airports --file airports.csv
```

## NTSB

The NTSB publishes its aviation accident database as Microsoft Access files inside zip archives: `avall.zip`
covers 2008 to the present and `Pre2008.zip` covers earlier years. The importer downloads them and reads the
Access tables directly with a pure JavaScript reader, so no Microsoft tools or mdb-tools are needed:

```bash
npm run ingest -- ntsb
npm run ingest -- ntsb --dataset pre2008
npm run ingest -- ntsb --dataset avall,pre2008
```

Downloads are cached for a day in `MAYDAY_CACHE_DIR`, which defaults to the system temporary directory, so
an interrupted import does not fetch the archive again. Already-downloaded files can be imported directly:

```bash
npm run ingest -- ntsb --zip avall.zip
npm run ingest -- ntsb --mdb avall.mdb
```

CSV table exports made with mdb-tools still work:

```bash
npm run ingest -- ntsb --events events.csv --aircraft aircraft.csv --narratives narratives.csv
```

The Access database is read into memory. For `avall`, allow Node at least 4 GB with
`NODE_OPTIONS=--max-old-space-size=4096` if the import runs out of memory.

Positions come from `dec_latitude` and `dec_longitude`, falling back to the packed DMS columns. When neither
is present and the event happened within 3 miles of a known airport (`ev_nr_apt_id`), the airport position
is used and marked `approximate`.

The download URLs are defined in `NTSB_DATASETS` in `server/src/ingest/adapters/ntsb.ts`. If the NTSB moves
the files, pass `--url <download link>`.

## OpenSky Network aircraft registry

OpenSky publishes an aircraft database built from transponder data. It holds the 24-bit ICAO address,
registration, manufacturer, model, ICAO type designator and operator for each aircraft. OpenSky does not
publish accident records, so MAYDAY uses the registry to strengthen matching between sources:

- it fills a record's missing aircraft type, aircraft family and operator from its registration
- it derives an ICAO to IATA airline table, so `BAW548` and `BA548` are recognised as the same flight
- it backfills existing records after import, then runs a cross-reference sweep so newly matchable events
  are merged

```bash
npm run ingest -- opensky-aircraft
npm run ingest -- opensky-aircraft --file aircraft-database.csv
```

Registrations are reassigned after sales and hull losses, so a registry entry is applied only when the
airframe was built before the occurrence. Without a build date, it is applied only to occurrences from 2010
onwards. Values reported by an accident source always take precedence over the registry.

OpenSky has published the file under different names over time. If the default URL in
`server/src/ingest/registry.ts` no longer resolves, download the current aircraft database from
<https://opensky-network.org/datasets/#metadata/> and pass it with `--file`. Both double-quoted and
single-quoted CSV variants are supported.

OpenSky's historical flight tracks are available only through its research database, which requires an
approved account, so MAYDAY does not import tracks. Route lines remain approximate.

## Aviation Safety Network

ASN is the one source that cannot be automated.

ASN does not publish its database as an open dataset. It has no public API, and its terms of use do not
allow scraping, so MAYDAY does not include a scraper. Data can be licensed from the Flight Safety Foundation.
Third-party copies of ASN data that circulate online inherit the same terms. Convert the export to the shared layout below, with these additional columns:

| Column     | Meaning                                                                                |
| ---------- | -------------------------------------------------------------------------------------- |
| `asn_id`   | ASN record identifier                                                                  |
| `category` | ASN category such as `A1` (accident, hull loss) or `H2` (hijacking, repairable damage) |
| `nature`   | Flight nature; `Military` with category `C` is classified as a combat loss             |

```bash
npm run ingest -- asn --file asn-export.csv
```

## National investigation bodies

Occurrence lists from the AAIB (UK), BEA (France), TSB (Canada) and ATSB (Australia) are imported from CSV
files in the shared layout:

```bash
npm run ingest -- aaib --file aaib-occurrences.csv
```

To add another agency, insert a row into `sources` and add its code to `OFFICIAL_AGENCIES` in
`server/src/ingest/adapters/official.ts`.

## Wikidata

Queries the public SPARQL endpoint in four-year windows for every item that is an instance of
_aviation accident_ (Q744913) or one of its subclasses:

```bash
INGEST_USER_AGENT="MAYDAY-Ingest/1.0 (+https://example.org/contact)" npm run ingest -- wikidata --from 1939
```

Wikimedia asks automated clients to send a descriptive User-Agent with contact information. Pass `--file`
to ingest a SPARQL JSON result saved earlier.

## Synthetic load-test data

```bash
npm run ingest -- synthetic --count 30000
npm run ingest -- purge synthetic
```

This generates deterministic records titled "Synthetic record NNNNN" under the `synthetic` source. Use them
to test rendering and query performance at archive scale, and purge them before publishing.

## Shared CSV layout

Headers are case-insensitive. Only an identifier and a date are required.

| Column                                      | Notes                                              |
| ------------------------------------------- | -------------------------------------------------- |
| `report_id` / `occurrence_id` / `id`        | Stable identifier within the source                |
| `date` / `occurred_on`                      | `YYYY-MM-DD`, `MM/DD/YYYY`, `YYYY-MM` or `YYYY`    |
| `occurrence_class`                          | `Accident`, `Serious incident`, `Incident`         |
| `title`                                     | Official report title                              |
| `aircraft_type`, `aircraft_model`           | Free text; manufacturer and model are normalised   |
| `registration`, `operator`, `flight_number` |                                                    |
| `fatalities`, `injuries`, `occupants`       | Non-negative integers                              |
| `location`, `country`                       | Country as ISO alpha-2, alpha-3 or English name    |
| `latitude`, `longitude`                     | Decimal degrees                                    |
| `coordinate_precision`                      | `exact`, `approximate`, `locality` or `country`    |
| `heading`                                   | Reported heading in degrees true                   |
| `departure`, `departure_icao`               | Name and/or code; coordinates come from `airports` |
| `destination`, `destination_icao`           |                                                    |
| `summary`, `report_url`                     |                                                    |

## Custom datasets

Your own records can be added from CSV, a JSON array of records, or a GeoJSON FeatureCollection of points.
They use the shared layout below, plus an optional `kind` column (`accident`, `incident`, `hijacking`,
`attack`, `combat_loss` or `other`). In the desktop app, use **Data sources → Add a dataset**. From the
command line:

```bash
npm run ingest -- custom --file my-records.geojson
```

Custom records are cross-referenced like any other source, and `npm run ingest -- purge custom` removes them.

## Wikipedia summaries

The `wikipedia-summaries` sync step runs after Wikidata. It fills each Wikidata record that links to an
English Wikipedia article with that article's lead section, using Wikimedia's public page-summary API. No
key is needed. When the NTSB also covers an occurrence, its investigators' narrative takes precedence
because the NTSB ranks higher in reliability.

## Cross-referencing

Every import finishes with a cross-reference sweep over the events it touched. To sweep the whole archive,
for example after changing match weights, run:

```bash
npm run ingest -- dedupe
```

## Reviewing borderline matches

```sql
SELECT r.id, r.score, r.reasons, s.title AS record, e.title AS candidate
FROM dedupe_reviews r
JOIN source_records s ON s.id = r.record_id
JOIN events e ON e.id = r.event_id
WHERE r.status = 'open'
ORDER BY r.score DESC;
```

To merge a reviewed pair, point the record at the candidate event, mark the review `merged`, and run
`npm run ingest -- resolve`.
