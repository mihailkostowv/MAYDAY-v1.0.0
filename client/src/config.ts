const env = import.meta.env;

export interface BasemapConfig {
  tiles: string[];
  attribution: string;
  maxzoom: number;
}

export const appConfig = {
  apiBaseUrl: (env.VITE_API_URL ?? '').replace(/\/$/, ''),
  basemap: {
    tiles: [
      env.VITE_BASEMAP_TILES ??
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution:
      env.VITE_BASEMAP_ATTRIBUTION ??
      'Imagery &copy; <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, Maxar, Earthstar Geographics',
    maxzoom: Number(env.VITE_BASEMAP_MAXZOOM ?? 17),
  } satisfies BasemapConfig,
} as const;
