const INF = 1e20;

function edt1d(
  grid: Float64Array,
  offset: number,
  stride: number,
  length: number,
  f: Float64Array,
  v: Uint16Array,
  z: Float64Array,
): void {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = grid[offset]!;

  for (let q = 1, k = 0; q < length; q += 1) {
    f[q] = grid[offset + q * stride]!;
    const q2 = q * q;
    let s: number;
    do {
      const r = v[k]!;
      s = (f[q]! - f[r]! + q2 - r * r) / (q - r) / 2;
    } while (s <= z[k]! && --k > -1);
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }

  for (let q = 0, k = 0; q < length; q += 1) {
    while (z[k + 1]! < q) k += 1;
    const r = v[k]!;
    const distance = q - r;
    grid[offset + q * stride] = f[r]! + distance * distance;
  }
}

function edt2d(grid: Float64Array, width: number, height: number): void {
  const size = Math.max(width, height);
  const f = new Float64Array(size);
  const v = new Uint16Array(size);
  const z = new Float64Array(size + 1);
  for (let x = 0; x < width; x += 1) edt1d(grid, x, width, height, f, v, z);
  for (let y = 0; y < height; y += 1) edt1d(grid, y * width, 1, width, f, v, z);
}

/**
 * Renders a shape into a signed distance field encoded in the alpha channel, the format
 * MapLibre expects for `sdf: true` images. SDF icons can be recoloured, haloed and scaled
 * on the GPU without blurring, so a single texture serves every marker state.
 */
export function rasterizeSdf(
  size: number,
  draw: (context: CanvasRenderingContext2D, inner: number) => void,
  buffer = 6,
  radius = 8,
  cutoff = 0.25,
): ImageData {
  const full = size + buffer * 2;
  const canvas = document.createElement('canvas');
  canvas.width = full;
  canvas.height = full;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('2D canvas is unavailable');
  context.translate(buffer, buffer);
  draw(context, size);

  const source = context.getImageData(0, 0, full, full).data;
  const area = full * full;
  const outer = new Float64Array(area);
  const inner = new Float64Array(area);

  for (let i = 0; i < area; i += 1) {
    const alpha = source[i * 4 + 3]! / 255;
    if (alpha >= 1) {
      outer[i] = 0;
      inner[i] = INF;
    } else if (alpha <= 0) {
      outer[i] = INF;
      inner[i] = 0;
    } else {
      const d = 0.5 - alpha;
      outer[i] = d > 0 ? d * d : 0;
      inner[i] = d < 0 ? d * d : 0;
    }
  }

  edt2d(outer, full, full);
  edt2d(inner, full, full);

  const output = new ImageData(full, full);
  for (let i = 0; i < area; i += 1) {
    const distance = Math.sqrt(outer[i]!) - Math.sqrt(inner[i]!);
    output.data[i * 4] = 255;
    output.data[i * 4 + 1] = 255;
    output.data[i * 4 + 2] = 255;
    output.data[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(255 - 255 * (distance / radius + cutoff))));
  }
  return output;
}
