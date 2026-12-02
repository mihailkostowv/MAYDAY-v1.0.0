/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_BASEMAP_TILES?: string;
  readonly VITE_BASEMAP_ATTRIBUTION?: string;
  readonly VITE_BASEMAP_MAXZOOM?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
