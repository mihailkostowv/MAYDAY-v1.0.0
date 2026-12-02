import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { EVENT_KINDS, OUTCOMES, type EventKind, type Outcome } from '@mayday/shared';
import type { PointsIndex } from '../lib/pointsIndex';
import { latToMercatorY, lonToMercatorX } from '../lib/spatialGrid';
import { createPlaneIcon } from './icons';
import { globeTheme } from './theme';

export interface GpuFilter {
  kinds: readonly EventKind[];
  outcome: Outcome | null;
  yearFrom: number;
  yearTo: number;
}

const ATTRIBUTES = { corner: 0, mercator: 1, meta: 2, match: 3 } as const;

/** Zoom range over which glowing points morph into heading-aligned plane silhouettes. */
export const PLANE_MORPH_ZOOM: readonly [number, number] = [3.2, 5.2];

const VERTEX_SOURCE = `
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec2 a_mercator;
layout(location = 2) in vec4 a_meta;
layout(location = 3) in float a_match;

uniform vec2 u_viewport;
uniform float u_pixel_ratio;
uniform float u_plane_mix;
uniform float u_plane_size;
uniform float u_dot_size;
uniform float u_north_epsilon;
uniform vec2 u_years;
uniform int u_kind_mask;
uniform int u_outcome_mask;
uniform float u_use_matches;
uniform int u_hovered;
uniform int u_selected;
uniform int u_pass;
uniform float u_selection_scale;
uniform float u_selection_alpha;
uniform vec3 u_color_fatal;
uniform vec3 u_color_non_fatal;
uniform vec3 u_color_unknown;
uniform vec3 u_color_highlight;
uniform float u_dim;

out vec2 v_uv;
out vec3 v_color;
out float v_alpha;
out float v_plane;
out float v_glow;

const vec4 HIDDEN = vec4(2.0, 2.0, 2.0, 1.0);
const float GLOW_SCALE = 2.4;

void main() {
  bool selected = gl_InstanceID == u_selected;
  if (u_pass == 1 && !selected) {
    gl_Position = HIDDEN;
    return;
  }

  int kind = int(a_meta.y + 0.5);
  int outcome = int(a_meta.z + 0.5);
  if (u_pass == 0) {
    bool visible = a_meta.x >= u_years.x && a_meta.x <= u_years.y
      && ((u_kind_mask >> kind) & 1) == 1
      && ((u_outcome_mask >> outcome) & 1) == 1
      && (u_use_matches < 0.5 || a_match > 0.5)
      && !selected;
    if (!visible) {
      gl_Position = HIDDEN;
      return;
    }
  }

  float fade = 1.0;
#ifdef GLOBE
  vec3 sphere = projectToSphere(a_mercator);
  float facing = dot(sphere, u_projection_clipping_plane.xyz) + u_projection_clipping_plane.w;
  if (facing < 0.0) {
    gl_Position = HIDDEN;
    return;
  }
  fade = smoothstep(0.0, 0.16, facing);
#endif

  vec4 center = projectTile(a_mercator);
  vec4 north = projectTile(a_mercator - vec2(0.0, u_north_epsilon));
  vec2 c = center.xy / center.w;
  vec2 direction = (north.xy / north.w - c) * u_viewport;
  float length2 = dot(direction, direction);
  vec2 up = length2 > 1e-10 ? direction * inversesqrt(length2) : vec2(0.0, 1.0);

  float heading = radians(a_meta.w);
  float s = sin(heading);
  float k = cos(heading);
  vec2 forward = vec2(up.x * k + up.y * s, up.y * k - up.x * s);
  vec2 right = vec2(forward.y, -forward.x);

  bool hovered = gl_InstanceID == u_hovered;
  float size;
  if (u_pass == 1) {
    size = max(u_plane_size, 26.0) * 1.25 * u_selection_scale * GLOW_SCALE * u_pixel_ratio;
    v_plane = 1.0;
    v_glow = 1.0;
    v_alpha = fade * u_selection_alpha;
    v_color = u_color_highlight;
  } else {
    size = mix(u_dot_size, u_plane_size, u_plane_mix) * (hovered ? 1.4 : 1.0) * u_pixel_ratio;
    v_plane = u_plane_mix;
    v_glow = 0.0;
    v_alpha = fade * (hovered ? 1.0 : u_dim);
    vec3 base = outcome == 0 ? u_color_fatal : outcome == 1 ? u_color_non_fatal : u_color_unknown;
    v_color = hovered ? vec3(1.0) : base;
  }

  vec2 offset = (right * a_corner.x + forward * a_corner.y) * (size * 0.5);
  gl_Position = vec4((c + offset * 2.0 / u_viewport) * center.w, center.z, center.w);
  v_uv = a_corner;
}
`;

const FRAGMENT_SOURCE = `#version 300 es
precision highp float;

uniform sampler2D u_sdf;
uniform float u_dot_opacity;

in vec2 v_uv;
in vec3 v_color;
in float v_alpha;
in float v_plane;
in float v_glow;

out vec4 fragColor;

const float GLOW_SCALE = 2.4;

vec4 plane(vec2 uv, vec3 tint) {
  if (abs(uv.x) > 1.0 || abs(uv.y) > 1.0) return vec4(0.0);
  float distance = texture(u_sdf, vec2(uv.x * 0.5 + 0.5, 0.5 - uv.y * 0.5)).a;
  float width = max(fwidth(distance) * 0.7, 0.004);
  float body = smoothstep(0.75 - width, 0.75 + width, distance);
  float outline = smoothstep(0.6 - width, 0.6 + width, distance);
  vec3 color = mix(vec3(0.04, 0.04, 0.05), tint, outline > 0.0 ? body / outline : 0.0);
  return vec4(color, outline * mix(0.82, 1.0, body));
}

void main() {
  float radius = length(v_uv);

  if (v_glow > 0.5) {
    vec4 silhouette = plane(v_uv * GLOW_SCALE, v_color);
    float halo = (1.0 - smoothstep(0.0, 1.0, radius)) * 0.42;
    float ring = smoothstep(0.46, 0.5, radius) * (1.0 - smoothstep(0.5, 0.56, radius)) * 0.5;
    float glowAlpha = max(halo * halo * 1.6, ring);
    vec3 color = silhouette.rgb * silhouette.a + v_color * glowAlpha * (1.0 - silhouette.a);
    float alpha = (silhouette.a + glowAlpha * (1.0 - silhouette.a)) * v_alpha;
    if (alpha < 0.004) discard;
    fragColor = vec4(color * v_alpha, alpha);
    return;
  }

  float core = 1.0 - smoothstep(0.28, 0.5, radius);
  float glow = (1.0 - smoothstep(0.1, 1.0, radius)) * 0.38;
  float dotAlpha = max(core, glow) * u_dot_opacity;
  vec3 dotColor = mix(v_color, vec3(1.0), core * 0.25);
  vec4 silhouette = plane(v_uv, v_color);

  vec3 color = mix(dotColor, silhouette.rgb, v_plane);
  float alpha = mix(dotAlpha, silhouette.a, v_plane) * v_alpha;
  if (alpha < 0.004) discard;
  fragColor = vec4(color * alpha, alpha);
}
`;

export const SELECTION_ANIMATION_MS = 420;

/** Ease-out with a small overshoot so a newly selected plane pops into place. */
export function selectionScale(elapsedMs: number): number {
  const t = Math.min(1, Math.max(0, elapsedMs / SELECTION_ANIMATION_MS));
  const overshoot = 1.9;
  const eased = 1 + (overshoot + 1) * (t - 1) ** 3 + overshoot * (t - 1) ** 2;
  return 0.55 + 0.45 * eased;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function kindMask(kinds: readonly EventKind[]): number {
  if (kinds.length === 0) return (1 << EVENT_KINDS.length) - 1;
  return kinds.reduce((mask, kind) => mask | (1 << EVENT_KINDS.indexOf(kind)), 0);
}

export function outcomeMask(outcome: Outcome | null): number {
  return outcome === null ? (1 << OUTCOMES.length) - 1 : 1 << OUTCOMES.indexOf(outcome);
}

/** Packs the points index into interleaved per-instance buffers: mercator xy and year/kind/outcome/heading. */
export function packInstances(index: PointsIndex): { mercator: Float32Array; meta: Float32Array } {
  const mercator = new Float32Array(index.count * 2);
  const meta = new Float32Array(index.count * 4);
  for (let i = 0; i < index.count; i += 1) {
    mercator[i * 2] = lonToMercatorX(index.lon[i]!);
    mercator[i * 2 + 1] = latToMercatorY(index.lat[i]!);
    meta[i * 4] = index.year[i]!;
    meta[i * 4 + 1] = index.kind[i]!;
    meta[i * 4 + 2] = index.outcome[i]!;
    meta[i * 4 + 3] = Math.max(0, index.heading[i]!);
  }
  return { mercator, meta };
}

interface Program {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

/**
 * Draws every mapped event in a single instanced draw call. Instance data is uploaded
 * once per dataset; filters, hover and selection are uniforms, and search matches are a
 * one-byte-per-event buffer, so interaction never re-uploads geometry or touches the
 * map's worker. Shaders are compiled per projection variant using MapLibre's projection
 * prelude, which keeps markers exactly registered with the globe and its horizon.
 */
export class EventLayer implements CustomLayerInterface {
  readonly id: string;
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;

  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private programs = new Map<string, Program>();
  private vao: WebGLVertexArrayObject | null = null;
  private buffers: { corner: WebGLBuffer; mercator: WebGLBuffer; meta: WebGLBuffer; match: WebGLBuffer } | null = null;
  private texture: WebGLTexture | null = null;
  private count = 0;
  private pendingIndex: PointsIndex | null = null;
  private pendingMatches: Uint8Array | null = null;
  private filter: GpuFilter = { kinds: [], outcome: null, yearFrom: 0, yearTo: 9999 };
  private useMatches = false;
  private hovered = -1;
  private selected = -1;
  private selectedAt = 0;

  constructor(id = 'events-gpu') {
    this.id = id;
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl;
    const corner = gl.createBuffer()!;
    const mercator = gl.createBuffer()!;
    const meta = gl.createBuffer()!;
    const match = gl.createBuffer()!;
    this.buffers = { corner, mercator, meta, match };

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corner);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(ATTRIBUTES.corner);
    gl.vertexAttribPointer(ATTRIBUTES.corner, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, mercator);
    gl.enableVertexAttribArray(ATTRIBUTES.mercator);
    gl.vertexAttribPointer(ATTRIBUTES.mercator, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(ATTRIBUTES.mercator, 1);

    gl.bindBuffer(gl.ARRAY_BUFFER, meta);
    gl.enableVertexAttribArray(ATTRIBUTES.meta);
    gl.vertexAttribPointer(ATTRIBUTES.meta, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(ATTRIBUTES.meta, 1);

    gl.bindBuffer(gl.ARRAY_BUFFER, match);
    gl.enableVertexAttribArray(ATTRIBUTES.match);
    gl.vertexAttribPointer(ATTRIBUTES.match, 1, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.vertexAttribDivisor(ATTRIBUTES.match, 1);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    const sdf = createPlaneIcon().data;
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sdf.width, sdf.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, sdf.data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (this.pendingIndex) this.upload(this.pendingIndex);
    if (this.pendingMatches) this.uploadMatches(this.pendingMatches);
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext): void {
    for (const { program } of this.programs.values()) gl.deleteProgram(program);
    this.programs.clear();
    if (this.buffers) for (const buffer of Object.values(this.buffers)) gl.deleteBuffer(buffer);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.texture) gl.deleteTexture(this.texture);
    this.buffers = null;
    this.vao = null;
    this.texture = null;
    this.map = null;
    this.gl = null;
  }

  setPoints(index: PointsIndex): void {
    this.pendingIndex = index;
    this.hovered = -1;
    this.selected = -1;
    this.pendingMatches = new Uint8Array(index.count);
    if (this.gl) {
      this.upload(index);
      this.uploadMatches(this.pendingMatches);
    }
  }

  setFilter(filter: GpuFilter, matches: Uint8Array | null): void {
    this.filter = filter;
    this.useMatches = matches !== null;
    if (matches) {
      this.pendingMatches = matches;
      if (this.gl) this.uploadMatches(matches);
    }
    this.map?.triggerRepaint();
  }

  setHovered(position: number): void {
    if (position === this.hovered) return;
    this.hovered = position;
    this.map?.triggerRepaint();
  }

  setSelected(position: number): void {
    if (position === this.selected) return;
    this.selected = position;
    this.selectedAt = performance.now();
    this.map?.triggerRepaint();
  }

  private upload(index: PointsIndex): void {
    const gl = this.gl!;
    const { mercator, meta } = packInstances(index);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers!.mercator);
    gl.bufferData(gl.ARRAY_BUFFER, mercator, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers!.meta);
    gl.bufferData(gl.ARRAY_BUFFER, meta, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.count = index.count;
    this.map?.triggerRepaint();
  }

  private uploadMatches(matches: Uint8Array): void {
    const gl = this.gl!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers!.match);
    gl.bufferData(gl.ARRAY_BUFFER, matches, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  private compile(gl: WebGL2RenderingContext, shaderData: CustomRenderMethodInput['shaderData']): Program {
    const cached = this.programs.get(shaderData.variantName);
    if (cached) return cached;

    const build = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(`Event layer shader failed to compile: ${gl.getShaderInfoLog(shader) ?? 'unknown error'}`);
      }
      return shader;
    };

    const vertex = build(
      gl.VERTEX_SHADER,
      `#version 300 es\n${shaderData.vertexShaderPrelude}\n${shaderData.define}\n${VERTEX_SOURCE}`,
    );
    const fragment = build(gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
    const program = gl.createProgram()!;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Event layer program failed to link: ${gl.getProgramInfoLog(program) ?? 'unknown error'}`);
    }

    const names = [
      'u_projection_matrix',
      'u_projection_fallback_matrix',
      'u_projection_tile_mercator_coords',
      'u_projection_clipping_plane',
      'u_projection_transition',
      'u_viewport',
      'u_pixel_ratio',
      'u_plane_mix',
      'u_plane_size',
      'u_dot_size',
      'u_dot_opacity',
      'u_north_epsilon',
      'u_years',
      'u_kind_mask',
      'u_outcome_mask',
      'u_use_matches',
      'u_hovered',
      'u_selected',
      'u_color_fatal',
      'u_color_non_fatal',
      'u_color_unknown',
      'u_dim',
      'u_pass',
      'u_selection_scale',
      'u_selection_alpha',
      'u_color_highlight',
      'u_sdf',
    ];
    const entry: Program = {
      program,
      uniforms: new Map(names.map((name) => [name, gl.getUniformLocation(program, name)])),
    };
    this.programs.set(shaderData.variantName, entry);
    return entry;
  }

  render(gl: WebGL2RenderingContext | WebGLRenderingContext, options: CustomRenderMethodInput): void {
    if (this.count === 0 || !this.vao || !this.map) return;
    const gl2 = gl as WebGL2RenderingContext;
    const { program, uniforms } = this.compile(gl2, options.shaderData);
    const u = (name: string) => uniforms.get(name) ?? null;
    const projection = options.defaultProjectionData;
    const zoom = this.map.getZoom();
    const pixelRatio = this.map.getPixelRatio();
    const planeMix = smoothstep(PLANE_MORPH_ZOOM[0], PLANE_MORPH_ZOOM[1], zoom);

    gl2.useProgram(program);
    gl2.uniformMatrix4fv(u('u_projection_matrix'), false, projection.mainMatrix);
    gl2.uniformMatrix4fv(u('u_projection_fallback_matrix'), false, projection.fallbackMatrix);
    gl2.uniform4fv(u('u_projection_tile_mercator_coords'), projection.tileMercatorCoords);
    gl2.uniform4fv(u('u_projection_clipping_plane'), projection.clippingPlane);
    gl2.uniform1f(u('u_projection_transition'), projection.projectionTransition);
    gl2.uniform2f(u('u_viewport'), gl2.drawingBufferWidth, gl2.drawingBufferHeight);
    gl2.uniform1f(u('u_pixel_ratio'), pixelRatio);
    gl2.uniform1f(u('u_plane_mix'), planeMix);
    gl2.uniform1f(u('u_plane_size'), 24 + Math.max(0, Math.min(6, zoom - 5)) * 1.6);
    gl2.uniform1f(u('u_dot_size'), 7 + Math.max(0, zoom - 1) * 1.6);
    gl2.uniform1f(u('u_dot_opacity'), 0.95);
    gl2.uniform1f(u('u_north_epsilon'), Math.max(2e-6, 4 / (512 * 2 ** zoom)));
    gl2.uniform2f(u('u_years'), this.filter.yearFrom, this.filter.yearTo);
    gl2.uniform1i(u('u_kind_mask'), kindMask(this.filter.kinds));
    gl2.uniform1i(u('u_outcome_mask'), outcomeMask(this.filter.outcome));
    gl2.uniform1f(u('u_use_matches'), this.useMatches ? 1 : 0);
    gl2.uniform1i(u('u_hovered'), this.hovered);
    gl2.uniform1i(u('u_selected'), this.selected);
    gl2.uniform3fv(u('u_color_fatal'), hexToRgb(globeTheme.planeFatal));
    gl2.uniform3fv(u('u_color_non_fatal'), hexToRgb(globeTheme.planeNonFatal));
    gl2.uniform3fv(u('u_color_unknown'), hexToRgb(globeTheme.planeUnknown));
    gl2.uniform1f(u('u_dim'), this.selected >= 0 ? 0.5 : 1);

    gl2.activeTexture(gl2.TEXTURE0);
    gl2.bindTexture(gl2.TEXTURE_2D, this.texture);
    gl2.uniform1i(u('u_sdf'), 0);

    gl2.enable(gl2.BLEND);
    gl2.blendFunc(gl2.ONE, gl2.ONE_MINUS_SRC_ALPHA);
    gl2.disable(gl2.DEPTH_TEST);

    gl2.uniform3fv(u('u_color_highlight'), hexToRgb(globeTheme.highlight));
    gl2.bindVertexArray(this.vao);
    gl2.uniform1i(u('u_pass'), 0);
    gl2.drawArraysInstanced(gl2.TRIANGLE_STRIP, 0, 4, this.count);

    if (this.selected >= 0 && this.selected < this.count) {
      const elapsed = performance.now() - this.selectedAt;
      gl2.uniform1i(u('u_pass'), 1);
      gl2.uniform1f(u('u_selection_scale'), selectionScale(elapsed));
      gl2.uniform1f(u('u_selection_alpha'), Math.min(1, elapsed / 160));
      gl2.drawArraysInstanced(gl2.TRIANGLE_STRIP, 0, 4, this.count);
      if (elapsed < SELECTION_ANIMATION_MS) this.map.triggerRepaint();
    }
    gl2.bindVertexArray(null);
    gl2.bindTexture(gl2.TEXTURE_2D, null);
  }
}
