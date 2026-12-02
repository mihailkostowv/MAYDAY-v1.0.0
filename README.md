# MAYDAY

An interactive 3D globe of documented aviation accidents, hijackings, attacks and combat losses from 1939 to
today. Every occurrence is assembled from multiple sources (official investigation bodies, curated databases
and Wikidata), deduplicated in PostGIS, and rendered as a single marker on a WebGL globe.

## Download

The Windows installer is published with every [GitHub release](../../releases). It includes the globe,
the API, an embedded PostGIS database and a prebuilt archive snapshot from the public sources, so it is
ready on first launch and updates itself weekly. See [docs/desktop.md](docs/desktop.md).

## Features

- **WebGL globe** built on MapLibre GL with globe projection, satellite imagery and an atmosphere effect.
- **Instanced GPU rendering.** Every event is one instance in a custom WebGL2 layer drawn with a single
  call. Filters are shader uniforms, so changing them uploads no geometry. Glowing density points morph into
  heading-aligned SDF planes as you zoom, and picking uses a CPU spatial grid that never stalls the GPU.
- **Instant filtering** by free text, event type, outcome and year range, with a live per-year histogram.
- **Automatic data.** One command, or the server's background scheduler, builds and refreshes the archive
  from public sources, and the desktop installer ships a prebuilt snapshot.
- **High refresh rates.** All animation is time-based, per-frame work stays a small fraction of a 120 Hz
  budget, and a built-in frame-pacing monitor (`?perf`) shows it.
- **Fly-to selection.** Selecting an event centres it with an eased camera flight that accounts for the
  panels, highlights the plane in amber with a pulse, and draws its approximate route as a fading
  great-circle line.
- **Clear labelling.** Route labels use collision detection and fade transitions, and headings and routes
  are marked as reported or estimated.
- **Multi-source database.** Importers cover the NTSB database (downloaded and read directly), Wikidata,
  the OpenSky aircraft registry, licensed ASN exports and the AAIB, BEA, TSB and ATSB. Records are
  deduplicated at ingest and by a PostGIS cross-reference sweep, with an auditable scoring model.
- **Fluid interface.** A spring-animated sidebar drawer, an expanding toolbar search, a draggable mobile
  bottom sheet and spring-loaded sheets and disclosures.
- **Windows desktop app.** An Electron build with an embedded PGlite/PostGIS database and one-click imports.
- **Shareable state.** The selection and filters live in the URL.
- **Accessible.** The UI supports keyboard navigation (`⌘K` or `/` to search, `Esc` to close) and respects
  reduced-motion and reduced-transparency preferences.

## Stack

| Layer    | Technology                                                                                  |
| -------- | ------------------------------------------------------------------------------------------- |
| Client   | React 19, TypeScript, Vite, MapLibre GL, TanStack Query and Virtual, zustand, Motion, Radix |
| Server   | Node 22, Fastify 5, node-postgres, zod                                                      |
| Database | PostgreSQL 16 with PostGIS 3 and pg_trgm, or embedded PGlite with PostGIS on desktop        |
| Desktop  | Electron 45, electron-builder (NSIS installer)                                              |
| Tooling  | npm workspaces, Vitest, ESLint, Prettier, tsup, GitHub Actions, Docker                      |

## Quick start

Requirements: Node 22 or later and Docker. Any PostgreSQL 16 with PostGIS also works.

```bash
cp .env.example .env
npm install
docker compose up -d db
npm run db:migrate
```

Build the archive from every free source (airports, the OpenSky registry, Wikidata and both NTSB
archives). No API keys are needed. Alternatively, set `AUTO_SYNC=weekly` to have the API server build it
and keep it current. See [docs/ingest.md](docs/ingest.md).

```bash
npm run data:sync
```

To try the interface at archive scale without downloading anything, generate synthetic load-test records and
remove them later with `npm run ingest -- purge synthetic`:

```bash
npm run ingest -- synthetic --count 30000
```

Start the API on port 4000 and the client on port 5173. The client proxies `/api` to the API.

```bash
npm run dev
```

### Docker

The image builds the client and the server, applies migrations on start, and serves both from one process.

```bash
docker compose up -d --build
docker compose exec app node server/dist/ingest/cli.js wikidata
```

Open <http://localhost:4000>.

## Scripts

| Command                    | Description                                         |
| -------------------------- | --------------------------------------------------- |
| `npm run dev`              | API with file watching, plus the Vite dev server    |
| `npm run build`            | Production builds of the server and the client      |
| `npm run typecheck`        | Type-check every workspace                          |
| `npm test`                 | Unit tests (Vitest)                                 |
| `npm run lint`             | ESLint                                              |
| `npm run format`           | Prettier                                            |
| `npm run db:migrate`       | Apply pending SQL migrations                        |
| `npm run ingest -- <cmd>`  | Import or maintain data (`help` lists the commands) |
| `npm run desktop:start`    | Build and run the desktop app from source           |
| `npm run desktop:dist:win` | Build the Windows installer                         |

## Project structure

```
mayday/
├── client/                    React application
│   └── src/
│       ├── components/        about, data, detail, globe, layout, sidebar, ui
│       ├── globe/             GlobeEngine, instanced EventLayer, map style, SDF icons
│       ├── hooks/             data fetching, debounced filters, URL state, desktop imports
│       ├── lib/               typed-array points index, spatial grid, geodesic maths, formatting
│       ├── services/          API client and desktop bridge
│       ├── state/             zustand store
│       └── styles/            design tokens, base styles, map overrides
├── server/                    Fastify API and ingest pipeline
│   ├── migrations/            SQL schema (PostGIS)
│   └── src/
│       ├── bin/               migration entry point
│       ├── db/                database interface, PostgreSQL backend, migrations
│       ├── ingest/            adapters, registry, normalisation, deduplication, CLI
│       ├── lib/               filters, search, cursors, geo, response cache
│       ├── repositories/      SQL queries
│       └── routes/            HTTP handlers
├── desktop/                   Electron app
│   ├── src/                   main process, preload bridge, embedded archive service
│   ├── scripts/               staging for electron-builder
│   └── electron-builder.yml   Windows installer configuration
├── packages/shared/           domain types and API contracts
└── docs/                      architecture, data model, ingest, desktop, API
```

## Configuration

All settings are environment variables and are documented in [`.env.example`](.env.example). The basemap can
be swapped for any XYZ raster source with `VITE_BASEMAP_TILES` and `VITE_BASEMAP_ATTRIBUTION`.

## Documentation

- [Architecture and rendering pipeline](docs/architecture.md)
- [Data model and deduplication](docs/data-model.md)
- [Ingesting data](docs/ingest.md)
- [Desktop app](docs/desktop.md)
- [API reference](docs/api.md)

## Data and attribution

- **NTSB** data is a work of the US Government and is in the public domain.
- **Wikidata** content is available under CC0.
- **Aviation Safety Network** data requires a licence from the Flight Safety Foundation. The adapter only reads
  licensed exports.
- **Agency data**: the AAIB, BEA, TSB and ATSB publish under their respective open government licences.
- **Imagery** is provided by Esri World Imagery. Check Esri's terms for your deployment, or configure another
  provider.
- **Airport reference data** comes from [OurAirports](https://ourairports.com/data/) and is in the public domain.
- **Aircraft registry** data comes from the [OpenSky Network](https://opensky-network.org) and is used under its
  terms.

Coverage is incomplete, positions may be approximate, and route lines are not flight tracks. The archive
documents events and is not a source of safety statistics.

## License

[MIT](LICENSE)
