import { rasterizeSdf } from './sdf';
import { globeTheme } from './theme';

export const ICON_PIXEL_RATIO = 2;

const PLANE_PATH =
  'M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z';

export interface GeneratedImage {
  data: ImageData;
  sdf?: boolean;
}

/** North-pointing aircraft silhouette as an SDF, 32 CSS px at icon-size 1. */
export function createPlaneIcon(): GeneratedImage {
  const size = 32 * ICON_PIXEL_RATIO;
  const path = new Path2D(PLANE_PATH);
  const data = rasterizeSdf(
    size,
    (context, inner) => {
      const scale = inner / 24;
      context.scale(scale, scale);
      context.fillStyle = '#fff';
      context.fill(path);
    },
    6 * ICON_PIXEL_RATIO,
    8 * ICON_PIXEL_RATIO,
  );
  return { data, sdf: true };
}

function canvas2d(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * ICON_PIXEL_RATIO);
  canvas.height = Math.ceil(height * ICON_PIXEL_RATIO);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('2D canvas is unavailable');
  context.scale(ICON_PIXEL_RATIO, ICON_PIXEL_RATIO);
  return context;
}

function snapshot(context: CanvasRenderingContext2D): ImageData {
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height);
}

export function createLabelPill(text: string, variant: 'primary' | 'secondary' = 'primary'): GeneratedImage {
  const fontSize = 12;
  const paddingX = 9;
  const height = 24;
  const measure = canvas2d(1, 1);
  measure.font = `600 ${fontSize}px ${globeTheme.fontFamily}`;
  const textWidth = Math.ceil(measure.measureText(text).width);
  const width = textWidth + paddingX * 2 + 2;
  const context = canvas2d(width, height);
  const radius = 7;

  context.beginPath();
  context.roundRect(0.5, 0.5, width - 1, height - 1, radius);
  context.fillStyle = globeTheme.label.background;
  context.fill();
  context.lineWidth = 1;
  context.strokeStyle = globeTheme.label.border;
  context.stroke();

  context.font = `600 ${fontSize}px ${globeTheme.fontFamily}`;
  context.fillStyle = variant === 'primary' ? globeTheme.label.text : globeTheme.label.secondary;
  context.textBaseline = 'middle';
  context.fillText(text, paddingX + 1, height / 2 + 0.5);
  return { data: snapshot(context) };
}

let fontsReady: Promise<void> | null = null;

export function whenFontsReady(): Promise<void> {
  fontsReady ??= Promise.all([document.fonts.load(`600 12px ${globeTheme.fontFamily}`)])
    .then(() => undefined)
    .catch(() => undefined);
  return fontsReady;
}
