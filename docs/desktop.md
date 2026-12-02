# Desktop app

The desktop edition packages the complete archive (globe, API, database and importers) into one Windows
installer. It needs no Docker, PostgreSQL or Node installation.

## How it works

```
┌──────────────────────────┐   IPC    ┌───────────────────────┐  utility process  ┌──────────────────────────────┐
│ Renderer (React client)  │ ───────▶ │ Electron main process │ ────────────────▶ │ Archive service              │
│ loaded from 127.0.0.1    │ ◀─────── │ window, menus, dialogs│ ◀──────────────── │ Fastify API + PGlite/PostGIS │
└──────────────────────────┘ progress └───────────────────────┘                   │ import queue                 │
                                                                                  └──────────────────────────────┘
```

- **Archive service** (`desktop/src/backend`) runs in an Electron utility process, so long imports never
  block the window. It opens an embedded PGlite database in the user's application data folder, applies the
  same migrations as the server, and serves the bundled client and the API on a random loopback port.
- **Main process** (`desktop/src/main.ts`) creates a frameless window with native Windows caption buttons
  overlaid on the toolbar, forwards import requests to the service, and opens external links in the browser.
- **Preload** (`desktop/src/preload.ts`) exposes a small, typed `window.maydayDesktop` bridge to the sandboxed
  renderer: start, cancel and observe imports, pick files, and remove sources.

The database and download cache live in `%APPDATA%\MAYDAY` on Windows. Uninstalling keeps them, and deleting
that folder resets the archive.

## Data on first launch

The installer embeds a prebuilt archive snapshot, which the release workflow builds from the public
sources. On first launch the app restores that snapshot into `%APPDATA%\MAYDAY\archive`, so the globe is
populated immediately and works offline. Later launches use the user's own copy, and the snapshot is never
reapplied over it.

The archive then keeps itself current. Shortly after launch, and every hour after that, the app checks
whether an update is due. With **Automatic updates** on (the default) it re-syncs Wikidata and the NTSB
archive weekly and the aircraft registry monthly. Progress appears as a pill in the toolbar. An installer
built without a snapshot starts empty and builds its archive in the background on first launch, which needs
an internet connection.

Automatic updates and **Update now** are in **Data sources**.

## Importing individual sources

**Data sources** (the database icon in the toolbar) also imports single sources:

1. **Airports**: reference data for drawing routes
2. **Wikidata**: notable accidents worldwide with coordinates
3. **NTSB, 2008 to present** and **NTSB, earlier years**: the official US database, downloaded and read
   directly
4. **OpenSky aircraft registry**: fills in aircraft types and operators and improves cross-source matching

Every import runs in the background, reports progress, can be cancelled, and ends with a cross-reference
sweep that merges events reported by more than one source. Licensed ASN exports and agency CSV files can be
imported from **CSV import**.

The embedded engine runs PostgreSQL in WebAssembly on a single thread, so large imports take longer than on a
hosted PostgreSQL server. The globe stays usable while they run.

## Building the installer

On Windows:

```powershell
npm ci
npm run data:snapshot
npm run desktop:dist:win
```

`data:snapshot` downloads every public source and takes a while. Skip it to build an installer that fetches
its data on first launch instead.

The installer is written to `desktop\release\MAYDAY-Setup-<version>.exe`.

On Linux the same command cross-compiles the Windows installer. It requires Wine with 32-bit support,
which electron-builder needs to generate the NSIS uninstaller:

```bash
sudo dpkg --add-architecture i386 && sudo apt-get update
sudo apt-get install -y wine64 wine32:i386
npm run desktop:dist:win
```

To run the desktop app from source without packaging it:

```bash
npm run desktop:start
```

### Releases

`.github/workflows/desktop.yml` builds the installer on `windows-latest`. Run it manually from the Actions tab
to get the installer as a build artifact, or push a version tag to publish it to a GitHub release:

```bash
git tag v1.0.0
git push origin v1.0.0
```

### Code signing

The installer is unsigned, so Windows SmartScreen warns on first launch ("More info", then "Run anyway").
To sign it, provide a code-signing certificate through electron-builder's `CSC_LINK` and `CSC_KEY_PASSWORD`
environment variables (or `WIN_CSC_LINK`) in the release workflow. Remove `CSC_IDENTITY_AUTO_DISCOVERY` from
the workflow when you do.

### Graphics

The globe needs WebGL 2. The app enables Chromium's SwiftShader fallback, so machines without usable GPU
drivers (virtual machines and remote desktop sessions) still render the globe in software, though more slowly.
If WebGL is unavailable entirely, the globe shows a notice and the list, search and record details keep
working.
