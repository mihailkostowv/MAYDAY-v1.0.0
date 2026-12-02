# Architecture

MAYDAY has three parts that share one set of TypeScript types:

```
┌──────────────────────────────┐        ┌───────────────────────────────┐        ┌──────────────────────────┐
│ client (React + MapLibre)    │  HTTP  │ server (Fastify)              │  SQL   │ PostgreSQL + PostGIS     │
│                              │ ─────▶ │                               │ ─────▶ │                          │
│ GlobeEngine + EventLayer     │        │ /api/points   pre-encoded     │        │ events          canonical│
│ Sidebar / Detail (React DOM) │        │ /api/events   keyset paging   │        │ source_records  raw+norm │
│ zustand store + React Query  │        │ /api/events/match  full-text  │        │ dedupe_reviews  audit    │
└──────────────────────────────┘        └───────────────────────────────┘        │ merge_log       audit    │
                                                       ▲                         │ airports        geocoding│
                                                       │                         └──────────────────────────┘
                                         ingest CLI ───┘  NTSB · Wikidata · OpenSky registry · ASN · AAIB · BEA · TSB · ATSB
```

`packages/shared` holds the domain enums and API contracts. The server bundles it at build time and the
client imports it directly through Vite.

The server reaches the database only through the `Database` interface in `server/src/db/database.ts`.
Hosted deployments back it with a PostgreSQL pool. The desktop app backs it with an embedded PGlite instance,
which is PostgreSQL with PostGIS compiled to WebAssembly, so both run the same SQL and migrations.

## Rendering pipeline

Rendering is designed so that the CPU does almost no per-frame work, even with tens of thousands of
markers.

1. **One columnar payload.** `GET /api/points` returns every mapped event as parallel arrays (ids, lon, lat,
   year, kind, outcome, heading, title). The server serialises and compresses it once per dataset version
   with Brotli and gzip and answers revalidations with `304`. 32,000 events come to about 340 KB over
   the wire.
2. **Instanced GPU layer.** `globe/EventLayer.ts` is a MapLibre custom WebGL2 layer. Each event becomes one
   instance in a static vertex buffer (mercator position, year, kind, outcome, heading) that is uploaded once
   per dataset. Every frame is a single `drawArraysInstanced` call over a four-vertex quad.
3. **Filtering in the shader.** Year range, event types and outcome are uniforms, and the vertex shader
   discards instances that do not match. Text search is a one-byte-per-event buffer, updated with a single
   `bufferData` call. No filter change re-uploads geometry, re-tiles data or touches a worker.
4. **Globe-correct projection.** Shaders are compiled per projection variant with MapLibre's projection
   prelude (`projectTile`), so markers stay registered with the globe through the globe-to-mercator
   transition. The globe's clipping plane hides instances on the far side, and a fade softens the horizon.
   Each plane is rotated against the projected screen-space north vector, so headings stay correct under
   any bearing and globe curvature.
5. **Level of detail without clustering.** Below zoom 3.2 each event is a soft glowing point. Overlapping
   points add up, so density reads as heat instead of being hidden behind cluster badges. Between zoom 3.2 and
   5.2 the points morph into SDF plane silhouettes with a dark outline, using one signed-distance texture
   with mipmaps for every size and colour.
6. **Picking on the CPU, not the GPU.** A uniform 512 × 512 mercator bucket grid (`lib/spatialGrid.ts`)
   finds candidates near the pointer, and only the closest few are projected for an exact pixel test. Hover
   never reads pixels back from the GPU. At low zoom the tooltip reports how many events are under the
   pointer, and clicking zooms in.
7. **No React on the hot path.** Hover state is a uniform and the tooltip is moved with a `transform`
   written directly to the DOM. The selection pulse is a CSS animation on a single MapLibre marker that
   hides behind the globe (`opacityWhenCovered`), so an idle map does not re-render.
8. **Full quality.** The map renders at the device's full pixel ratio with MSAA enabled. Satellite imagery,
   the atmosphere and the globe mesh are untouched. The maximum zoom is 15, where 32-bit GPU coordinates
   stay accurate to under half a pixel.
9. **Debounced inputs.** Search text settles for 220 ms and the year slider for 90 ms. Because a filter
   change costs only a uniform update, slider drags and chip toggles produce no main-thread long tasks.
10. **Virtualised list.** The results list renders only visible rows and pages through the API with keyset
    cursors.

When a selection is active, the other events dim to half opacity. The selected event is drawn by a second
pass of the same instanced program, with an amber silhouette, a soft halo and a ring. That pass reads the
same GPU buffers, so selecting an event shows on the next frame, with no GeoJSON update or worker round
trip. A time-based ease with a slight overshoot pops it into place.

### Frame pacing and high refresh rates

MapLibre renders from `requestAnimationFrame`, so the map runs at the display's refresh rate: 60, 120, 144
Hz or higher. Every animation in the app is driven by elapsed time, not by frame count:

- camera flights and eases use MapLibre's time-based animation
- interface springs come from Motion, which integrates over real time
- the idle globe rotation (`globe/IdleRotation.ts`) advances by `degreesPerSecond × Δt` with Δt clamped to
  50 ms, so it turns at the same speed at any refresh rate and never jumps after a stall or a tab switch.
  It starts after 12 seconds without input, stops on any pointer, wheel or key input, and is disabled
  while an event is selected or when reduced motion is preferred
- the selection pop-in is computed from elapsed time inside the layer's render call

What decides whether 120 Hz holds is the work done per frame. One frame has 8.3 ms. During continuous
camera motion, the app's main-thread JavaScript (MapLibre's frame preparation plus the app's own work)
measures about 1.7 ms per frame. The event layer issues two instanced draw calls for the entire archive.
Idle maps do not render at all.

Add `?perf` to the URL, or press **Shift+P**, to show a frame-pacing monitor. It reports the detected
display refresh rate, frames per second, p50, p95 and p99 frame times, and the share of frames that missed
their refresh budget.

### Interface motion

Panels use spring physics from Motion, with presets defined in `components/ui/motion.ts`:

- the sidebar is a drawer that springs out of view, and the globe, legend and camera padding follow it
- with the sidebar hidden, a search field expands from the toolbar (`⌘K` or `/`)
- on narrow screens the sidebar becomes a bottom sheet that can be dragged between three snap points,
  settling with the release velocity
- the detail panel, About sheet, Data Sources sheet and disclosures spring open, and dismissals use a short
  ease-in so closing feels immediate
- segmented controls slide their thumb with a shared layout animation

## Selection and camera

Selecting an event, from the list, the map or a `?event=` deep link, does three things:

- the store records the selection and increments a nonce, so selecting the same event again flies to it again
- the engine hides that instance in the GPU layer, shows an amber copy above the dataset, fades it in
  through a paint transition, dims every other event and starts the pulse marker
- the camera flies with `flyTo` and an ease-in-out curve, using padding so the target is centred in the area
  left visible by the sidebar and the detail panel

When the record has a departure airport, a great-circle route is drawn with a `line-gradient` that fades in
from transparent at the origin. A dashed line continues to the planned destination when one is known. Route
labels are canvas images placed with MapLibre's collision detection and fade transitions, so overlapping
labels give way instead of stacking.

## State

- **zustand** holds UI state: filters, selection and the current view. Components subscribe with
  shallow selectors.
- **React Query** caches server data. The points payload never goes stale within a session, and list and
  detail queries keep their previous data while refetching, so the UI never flashes empty.
- **URL state** mirrors the selection and filters with `history.replaceState`, so every view can be shared.
