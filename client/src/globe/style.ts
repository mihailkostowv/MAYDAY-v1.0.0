import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { BasemapConfig } from '../config';
import { globeTheme } from './theme';

export const SOURCE = {
  basemap: 'basemap',
  route: 'route',
  routeRemainder: 'route-remainder',
  routePoints: 'route-points',
} as const;

export const LAYER = {
  background: 'background',
  basemap: 'basemap',
  routeGlow: 'route-glow',
  routeLine: 'route-line',
  routeRemainder: 'route-remainder',
  routePoints: 'route-points',
  routeLabels: 'route-labels',
} as const;

const emptyCollection: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const routeRgb = globeTheme.route;

function layers(): LayerSpecification[] {
  return [
    { id: LAYER.background, type: 'background', paint: { 'background-color': globeTheme.globeBase } },
    {
      id: LAYER.basemap,
      type: 'raster',
      source: SOURCE.basemap,
      paint: {
        'raster-saturation': -0.16,
        'raster-contrast': 0.06,
        'raster-brightness-max': 0.86,
        'raster-fade-duration': 220,
      },
    },
    {
      id: LAYER.routeGlow,
      type: 'line',
      source: SOURCE.route,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 5, 10, 10],
        'line-blur': 4,
        'line-gradient': [
          'interpolate',
          ['linear'],
          ['line-progress'],
          0,
          `rgba(${routeRgb}, 0)`,
          1,
          `rgba(${routeRgb}, 0.22)`,
        ],
      },
    },
    {
      id: LAYER.routeLine,
      type: 'line',
      source: SOURCE.route,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.6, 10, 2.6],
        'line-gradient': [
          'interpolate',
          ['linear'],
          ['line-progress'],
          0,
          `rgba(${routeRgb}, 0.05)`,
          0.35,
          `rgba(${routeRgb}, 0.38)`,
          1,
          `rgba(${routeRgb}, 0.9)`,
        ],
      },
    },
    {
      id: LAYER.routeRemainder,
      type: 'line',
      source: SOURCE.routeRemainder,
      layout: { 'line-cap': 'round' },
      paint: {
        'line-width': 1.4,
        'line-color': 'rgba(255, 255, 255, 0.35)',
        'line-dasharray': [1.5, 2.5],
      },
    },
    {
      id: LAYER.routePoints,
      type: 'circle',
      source: SOURCE.routePoints,
      paint: {
        'circle-radius': 4.5,
        'circle-color': 'rgba(10, 10, 12, 0.9)',
        'circle-stroke-width': 2,
        'circle-stroke-color': ['case', ['==', ['get', 'role'], 'origin'], '#ffffff', 'rgba(255, 255, 255, 0.55)'],
        'circle-pitch-alignment': 'map',
      },
    },
    {
      id: LAYER.routeLabels,
      type: 'symbol',
      source: SOURCE.routePoints,
      layout: {
        'icon-image': ['concat', 'label:', ['get', 'variant'], ':', ['get', 'label']],
        'icon-anchor': 'bottom',
        'icon-offset': [0, -9],
        'icon-padding': 6,
        'icon-allow-overlap': false,
        'icon-ignore-placement': false,
        'icon-pitch-alignment': 'viewport',
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: {
        'icon-opacity': ['interpolate', ['linear'], ['zoom'], 1.5, 0, 2.5, 1],
      },
    },
  ];
}

export function createStyle(basemap: BasemapConfig): StyleSpecification {
  return {
    version: 8,
    projection: { type: 'globe' },
    sky: {
      'sky-color': globeTheme.space,
      'horizon-color': globeTheme.horizon,
      'fog-color': globeTheme.space,
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.4,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5, 0.65, 7, 0],
    },
    sources: {
      [SOURCE.basemap]: {
        type: 'raster',
        tiles: basemap.tiles,
        tileSize: 256,
        maxzoom: basemap.maxzoom,
        attribution: basemap.attribution,
      },
      [SOURCE.route]: { type: 'geojson', data: emptyCollection, lineMetrics: true },
      [SOURCE.routeRemainder]: { type: 'geojson', data: emptyCollection },
      [SOURCE.routePoints]: { type: 'geojson', data: emptyCollection },
    },
    layers: layers(),
  };
}
