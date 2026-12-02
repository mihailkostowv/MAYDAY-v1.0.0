import {
  AttributionControl,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
  type PaddingOptions,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { BasemapConfig } from '../config';
import { boundsOf, greatCircle, type Position } from '../lib/geodesic';
import type { PointFilter, PointsIndex } from '../lib/pointsIndex';
import { buildSpatialGrid, latToMercatorY, lonToMercatorX, queryRadius, type SpatialGrid } from '../lib/spatialGrid';
import { EventLayer, PLANE_MORPH_ZOOM } from './EventLayer';
import { IdleRotation } from './IdleRotation';
import { createLabelPill, ICON_PIXEL_RATIO, whenFontsReady } from './icons';
import { createStyle, LAYER, SOURCE } from './style';

export interface TooltipContent {
  title: string;
  meta: string;
}

export interface GlobeEngineOptions {
  container: HTMLElement;
  tooltip: HTMLElement;
  basemap: BasemapConfig;
  describe: (position: number) => TooltipContent | null;
  onSelect: (id: number) => void;
  onInteraction?: () => void;
  onLoad?: () => void;
}

export interface SelectionTarget {
  id: number;
  lon: number;
  lat: number;
  heading: number | null;
}

export interface RouteEndpoint {
  name: string;
  code: string | null;
  lon: number;
  lat: number;
}

export interface RouteGeometry {
  origin: RouteEndpoint;
  destination: RouteEndpoint | null;
  event: { lon: number; lat: number };
}

interface PickResult {
  position: number;
  nearby: number;
}

setWorkerUrl(workerUrl);

const HOME_VIEW = { center: [10, 30] as [number, number], zoom: 1.85, referenceSize: 928 };
const LABEL_MAX_LENGTH = 34;
const PICK_RADIUS_PX = 11;
const MAX_ZOOM = 15;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const emptyCollection: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function truncateLabel(text: string): string {
  return text.length > LABEL_MAX_LENGTH ? `${text.slice(0, LABEL_MAX_LENGTH - 1).trimEnd()}…` : text;
}

/**
 * Imperative wrapper around MapLibre. React components drive it through a small API
 * while every per-frame concern (hover, tooltip placement, animations) stays outside
 * the React render cycle. Events are drawn by {@link EventLayer}, a single instanced
 * WebGL2 draw call; picking uses a CPU spatial grid so it never stalls the GPU.
 */
export class GlobeEngine {
  private readonly map: MapLibreMap;
  private readonly options: GlobeEngineOptions;
  private readonly loaded: Promise<void>;
  private readonly resizeObserver: ResizeObserver;
  private readonly pulse: Marker;
  private readonly events = new EventLayer();
  private readonly rotation: IdleRotation;
  private padding: PaddingOptions = { top: 0, right: 0, bottom: 0, left: 0 };
  private index: PointsIndex | null = null;
  private grid: SpatialGrid | null = null;
  private visible: Uint8Array | null = null;
  private hovered: PickResult | null = null;
  private pointer: { x: number; y: number } | null = null;
  private pointerFrame = 0;
  private selection: SelectionTarget | null = null;
  private route: RouteGeometry | null = null;
  private interacted = false;
  private framed = false;
  private destroyed = false;

  constructor(options: GlobeEngineOptions) {
    this.options = options;
    this.map = new MapLibreMap({
      container: options.container,
      style: createStyle(options.basemap),
      center: HOME_VIEW.center,
      zoom: HOME_VIEW.zoom,
      minZoom: 0.2,
      maxZoom: MAX_ZOOM,
      maxPitch: 60,
      attributionControl: false,
      fadeDuration: 180,
      pixelRatio: window.devicePixelRatio || 1,
      maxTileCacheSize: 384,
      refreshExpiredTiles: false,
      dragRotate: true,
      pitchWithRotate: false,
      canvasContextAttributes: { antialias: true, powerPreference: 'high-performance' },
    });
    this.map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    this.map.setMissingStyleImageResolver((id) => this.resolveImage(id));

    const pulseElement = document.createElement('div');
    pulseElement.className = 'globe-pulse';
    pulseElement.innerHTML = '<span></span><span></span>';
    this.pulse = new Marker({ element: pulseElement, opacityWhenCovered: '0', pitchAlignment: 'map' });

    this.loaded = new Promise((resolve) => {
      this.map.once('load', () => {
        this.map.addLayer(this.events, LAYER.routeLabels);
        resolve();
        options.onLoad?.();
      });
    });

    this.rotation = new IdleRotation(this.map, () => this.selection === null && !prefersReducedMotion());
    this.map.once('load', () => this.rotation.start());

    this.bindInteractions();
    this.resizeObserver = new ResizeObserver(() => this.map.resize());
    this.resizeObserver.observe(options.container);
  }

  private async resolveImage(id: string): Promise<void> {
    if (this.map.hasImage(id)) return;
    const [kind, variant, ...rest] = id.split(':');
    if (kind !== 'label') return;
    await whenFontsReady();
    if (this.destroyed || this.map.hasImage(id)) return;
    const image = createLabelPill(rest.join(':'), variant === 'secondary' ? 'secondary' : 'primary');
    this.map.addImage(id, image.data, { pixelRatio: ICON_PIXEL_RATIO });
  }

  private bindInteractions(): void {
    const { map } = this;

    const markInteraction = () => {
      if (this.interacted) return;
      this.interacted = true;
      this.options.onInteraction?.();
    };
    map.on('dragstart', markInteraction);
    map.on('wheel', markInteraction);
    map.on('touchstart', markInteraction);

    map.on('movestart', () => this.hideTooltip());

    map.on('mousemove', (event: MapMouseEvent) => {
      this.pointer = { x: event.point.x, y: event.point.y };
      if (!this.pointerFrame) this.pointerFrame = requestAnimationFrame(() => this.processPointer());
    });

    map.getCanvas().addEventListener('mouseleave', () => {
      this.pointer = null;
      this.setHovered(null);
      this.hideTooltip();
      map.getCanvas().style.cursor = '';
    });

    map.on('click', (event: MapMouseEvent) => {
      if (this.selection) {
        const point = map.project([this.selection.lon, this.selection.lat]);
        if (Math.hypot(point.x - event.point.x, point.y - event.point.y) <= PICK_RADIUS_PX * 1.6) {
          this.options.onSelect(this.selection.id);
          return;
        }
      }
      const hit = this.pick(event.point.x, event.point.y);
      if (!hit || !this.index) return;
      const planes = map.getZoom() >= PLANE_MORPH_ZOOM[0];
      if (hit.nearby > 1 && !planes) {
        map.easeTo({
          center: event.lngLat,
          zoom: Math.min(map.getZoom() + 2, MAX_ZOOM),
          padding: this.padding,
          duration: prefersReducedMotion() ? 0 : 700,
          easing: easeInOutCubic,
        });
        return;
      }
      this.options.onSelect(this.index.ids[hit.position]!);
    });
  }

  /**
   * Finds the visible event nearest to a screen point. The spatial grid narrows the
   * search to nearby mercator cells, and only the closest candidates are projected to
   * screen space for an exact pixel distance test.
   */
  private pick(x: number, y: number): PickResult | null {
    const { map, grid, visible, index } = this;
    if (!grid || !visible || !index) return null;
    const lngLat = map.unproject([x, y]);
    const back = map.project(lngLat);
    if (Math.hypot(back.x - x, back.y - y) > 2) return null;

    const cx = lonToMercatorX(lngLat.lng);
    const cy = latToMercatorY(lngLat.lat);
    const edge = map.unproject([x + PICK_RADIUS_PX, y + PICK_RADIUS_PX]);
    let dx = Math.abs(lonToMercatorX(edge.lng) - cx);
    if (dx > 0.5) dx = 1 - dx;
    const radius = Math.max(dx, Math.abs(latToMercatorY(edge.lat) - cy), 1e-9);

    const candidates: Array<[number, number]> = [];
    let nearby = 0;
    queryRadius(grid, cx, cy, radius, (item, distanceSquared) => {
      if (visible[item] === 0) return;
      nearby += 1;
      candidates.push([item, distanceSquared]);
    });
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a[1] - b[1]);

    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const [item] of candidates.slice(0, 48)) {
      const point = map.project([index.lon[item]!, index.lat[item]!]);
      const distance = Math.hypot(point.x - x, point.y - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = item;
      }
    }
    return best >= 0 && bestDistance <= PICK_RADIUS_PX ? { position: best, nearby } : null;
  }

  private processPointer(): void {
    this.pointerFrame = 0;
    const { map, pointer } = this;
    if (!pointer || map.isMoving()) return;

    const hit = this.pick(pointer.x, pointer.y);
    map.getCanvas().style.cursor = hit ? 'pointer' : '';
    this.setHovered(hit);
    if (!hit) {
      this.hideTooltip();
      return;
    }

    const planes = map.getZoom() >= PLANE_MORPH_ZOOM[0];
    if (hit.nearby > 1 && !planes) {
      this.showTooltip(pointer, {
        title: `${hit.nearby.toLocaleString('en-US')} events here`,
        meta: 'Click to zoom in',
      });
      return;
    }
    const content = this.options.describe(hit.position);
    if (content) this.showTooltip(pointer, content);
    else this.hideTooltip();
  }

  private setHovered(hit: PickResult | null): void {
    if (this.hovered?.position === hit?.position) {
      this.hovered = hit;
      return;
    }
    this.hovered = hit;
    this.events.setHovered(hit?.position ?? -1);
  }

  private showTooltip(point: { x: number; y: number }, content: TooltipContent): void {
    const { tooltip, container } = this.options;
    const title = tooltip.firstElementChild as HTMLElement | null;
    const meta = tooltip.lastElementChild as HTMLElement | null;
    if (title && title.textContent !== content.title) title.textContent = content.title;
    if (meta && meta.textContent !== content.meta) meta.textContent = content.meta;

    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    const bounds = container.getBoundingClientRect();
    let x = point.x + 14;
    let y = point.y + 14;
    if (x + width > bounds.width - 8) x = point.x - width - 14;
    if (y + height > bounds.height - 8) y = point.y - height - 14;
    tooltip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    tooltip.dataset.visible = 'true';
  }

  private hideTooltip(): void {
    if (this.options.tooltip.dataset.visible === 'true') this.options.tooltip.dataset.visible = 'false';
  }

  /** Uploads the dataset to the GPU and builds the picking grid. Called once per dataset version. */
  setPoints(index: PointsIndex): void {
    if (this.index === index) return;
    this.index = index;
    this.grid = buildSpatialGrid(index.lon, index.lat);
    this.visible = new Uint8Array(index.count).fill(1);
    this.hovered = null;
    this.events.setPoints(index);
    if (this.selection) this.events.setSelected(index.positionById.get(this.selection.id) ?? -1);
  }

  /**
   * Applies filters as GPU uniforms. `positions` (the CPU result of the same filter) is
   * used only for picking, so hover and click ignore hidden events.
   */
  applyFilter(
    filter: Omit<PointFilter, 'allowedIds'>,
    allowedIds: ReadonlySet<number> | null,
    positions: Uint32Array,
  ): void {
    const index = this.index;
    if (!index) return;
    const visible = new Uint8Array(index.count);
    for (const position of positions) visible[position] = 1;
    this.visible = visible;

    let matches: Uint8Array | null = null;
    if (allowedIds) {
      matches = new Uint8Array(index.count);
      for (const id of allowedIds) {
        const position = index.positionById.get(id);
        if (position !== undefined) matches[position] = 255;
      }
    }
    this.events.setFilter(
      { kinds: filter.kinds, outcome: filter.outcome, yearFrom: filter.yearFrom, yearTo: filter.yearTo },
      matches,
    );
    if (this.hovered && visible[this.hovered.position] === 0) this.setHovered(null);
  }

  /**
   * Highlights an event. The highlight is drawn by the GPU layer's second pass, so it
   * appears on the next frame without a round trip through the map's worker.
   */
  async setSelection(target: SelectionTarget | null): Promise<void> {
    await this.loaded;
    if (this.destroyed) return;
    this.selection = target;
    this.events.setSelected(target && this.index ? (this.index.positionById.get(target.id) ?? -1) : -1);

    if (!target) {
      this.pulse.remove();
      return;
    }

    this.pulse.setLngLat([target.lon, target.lat]).addTo(this.map);
    const element = this.pulse.getElement();
    element.classList.remove('is-active');
    void element.offsetWidth;
    element.classList.add('is-active');
  }

  async setRoute(route: RouteGeometry | null): Promise<void> {
    await this.loaded;
    if (this.destroyed) return;
    this.route = route;
    const lineSource = this.map.getSource<GeoJSONSource>(SOURCE.route);
    const remainderSource = this.map.getSource<GeoJSONSource>(SOURCE.routeRemainder);
    const pointSource = this.map.getSource<GeoJSONSource>(SOURCE.routePoints);

    if (!route) {
      void lineSource?.setData(emptyCollection);
      void remainderSource?.setData(emptyCollection);
      void pointSource?.setData(emptyCollection);
      return;
    }

    const origin: Position = [route.origin.lon, route.origin.lat];
    const event: Position = [route.event.lon, route.event.lat];
    void lineSource?.setData({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: greatCircle(origin, event) },
    });

    const points: GeoJSON.Feature[] = [
      {
        type: 'Feature',
        properties: { role: 'origin', variant: 'primary', label: truncateLabel(route.origin.name), rank: 0 },
        geometry: { type: 'Point', coordinates: origin },
      },
    ];

    if (route.destination) {
      const destination: Position = [route.destination.lon, route.destination.lat];
      void remainderSource?.setData({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: greatCircle(event, destination) },
      });
      points.push({
        type: 'Feature',
        properties: {
          role: 'destination',
          variant: 'secondary',
          label: truncateLabel(`Planned: ${route.destination.name}`),
          rank: 1,
        },
        geometry: { type: 'Point', coordinates: destination },
      });
    } else {
      void remainderSource?.setData(emptyCollection);
    }

    void pointSource?.setData({ type: 'FeatureCollection', features: points });
  }

  flyTo(lon: number, lat: number): void {
    this.rotation.pause();
    const current = this.map.getZoom();
    const zoom = current < 4.5 ? 5.6 : Math.min(Math.max(current, 5.6), 11);
    if (prefersReducedMotion()) {
      this.map.jumpTo({ center: [lon, lat], zoom, padding: this.padding });
      return;
    }
    this.map.flyTo({
      center: [lon, lat],
      zoom,
      padding: this.padding,
      speed: 1.25,
      curve: 1.45,
      maxDuration: 2400,
      easing: easeInOutCubic,
      essential: false,
    });
  }

  fitRoute(): void {
    this.rotation.pause();
    const route = this.route;
    if (!route) return;
    const coordinates: Position[] = [
      ...greatCircle([route.origin.lon, route.origin.lat], [route.event.lon, route.event.lat], 16),
    ];
    if (route.destination) {
      coordinates.push(
        ...greatCircle([route.event.lon, route.event.lat], [route.destination.lon, route.destination.lat], 16),
      );
    }
    const [southWest, northEast] = boundsOf(coordinates);
    const gutter = 64;
    this.map.fitBounds([southWest, northEast], {
      padding: {
        top: (this.padding.top ?? 0) + gutter,
        right: (this.padding.right ?? 0) + gutter,
        bottom: (this.padding.bottom ?? 0) + gutter,
        left: (this.padding.left ?? 0) + gutter,
      },
      maxZoom: 9,
      duration: prefersReducedMotion() ? 0 : 1100,
      easing: easeInOutCubic,
    });
  }

  resetView(): void {
    this.rotation.pause();
    this.map.flyTo({
      center: HOME_VIEW.center,
      zoom: this.homeZoom(),
      bearing: 0,
      pitch: 0,
      padding: this.padding,
      duration: prefersReducedMotion() ? 0 : 1400,
      easing: easeInOutCubic,
      essential: false,
    });
  }

  zoomBy(delta: number): void {
    this.rotation.pause();
    this.map.easeTo({
      zoom: this.map.getZoom() + delta,
      duration: prefersReducedMotion() ? 0 : 280,
      padding: this.padding,
    });
  }

  /** Zoom that frames the whole globe inside the area left visible by the floating panels. */
  private homeZoom(): number {
    const { clientWidth, clientHeight } = this.options.container;
    const width = clientWidth - (this.padding.left ?? 0) - (this.padding.right ?? 0);
    const height = clientHeight - (this.padding.top ?? 0) - (this.padding.bottom ?? 0);
    const size = Math.max(160, Math.min(width, height));
    return Math.max(0.2, Math.min(2.4, HOME_VIEW.zoom + Math.log2(size / HOME_VIEW.referenceSize)));
  }

  setPadding(padding: PaddingOptions, animate: boolean): void {
    if (!this.framed) {
      this.framed = true;
      this.padding = padding;
      if (!this.interacted) this.map.jumpTo({ center: HOME_VIEW.center, zoom: this.homeZoom(), padding });
      else this.map.setPadding(padding);
      return;
    }
    const same =
      padding.top === this.padding.top &&
      padding.right === this.padding.right &&
      padding.bottom === this.padding.bottom &&
      padding.left === this.padding.left;
    if (same) return;
    this.padding = padding;
    if (animate && !prefersReducedMotion() && !this.map.isMoving()) {
      this.map.easeTo({ padding, duration: 450, easing: easeInOutCubic });
    } else {
      this.map.setPadding(padding);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.rotation.destroy();
    cancelAnimationFrame(this.pointerFrame);
    this.resizeObserver.disconnect();
    this.pulse.remove();
    this.map.remove();
  }
}
