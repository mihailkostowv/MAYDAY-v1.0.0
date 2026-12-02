import * as Slider from '@radix-ui/react-slider';
import { useEffect, useRef } from 'react';
import styles from './Filters.module.css';

export interface YearRangeProps {
  min: number;
  max: number;
  value: [number, number];
  onChange: (value: [number, number]) => void;
  histogram: Map<number, number> | null;
}

const HISTOGRAM_HEIGHT = 34;

function readColor(element: HTMLElement, property: string, fallback: string): string {
  return getComputedStyle(element).getPropertyValue(property).trim() || fallback;
}

/** Draws the per-year distribution on a canvas so dragging the range never re-renders DOM bars. */
function useHistogram(
  canvas: React.RefObject<HTMLCanvasElement | null>,
  histogram: Map<number, number> | null,
  min: number,
  max: number,
  range: [number, number],
) {
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const frame = requestAnimationFrame(() => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = element.clientWidth;
      if (width === 0) return;
      if (element.width !== Math.round(width * ratio)) element.width = Math.round(width * ratio);
      if (element.height !== Math.round(HISTOGRAM_HEIGHT * ratio))
        element.height = Math.round(HISTOGRAM_HEIGHT * ratio);
      const context = element.getContext('2d');
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, HISTOGRAM_HEIGHT);
      if (!histogram || histogram.size === 0) return;

      const years = max - min + 1;
      let peak = 1;
      for (const count of histogram.values()) peak = Math.max(peak, count);
      const slot = width / years;
      const barWidth = Math.max(1, slot - (slot > 3 ? 1 : 0.25));
      const active = readColor(element, '--color-accent-strong', '#ff453a');

      for (let year = min; year <= max; year += 1) {
        const count = histogram.get(year) ?? 0;
        if (count === 0) continue;
        const height = Math.max(1.5, Math.sqrt(count / peak) * (HISTOGRAM_HEIGHT - 2));
        const inside = year >= range[0] && year <= range[1];
        context.fillStyle = inside ? active : 'rgba(235, 235, 245, 0.16)';
        context.globalAlpha = inside ? 0.85 : 1;
        context.fillRect((year - min) * slot, HISTOGRAM_HEIGHT - height, barWidth, height);
      }
      context.globalAlpha = 1;
    });
    return () => cancelAnimationFrame(frame);
  }, [canvas, histogram, min, max, range]);
}

export function YearRange({ min, max, value, onChange, histogram }: YearRangeProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useHistogram(canvas, histogram, min, max, value);

  return (
    <div className={styles.range}>
      <div className={styles.rangeHeader}>
        <span className={styles.rangeValue}>
          <span className="tabular">{value[0]}</span>
          <span className={styles.rangeDash}>–</span>
          <span className="tabular">{value[1]}</span>
        </span>
        <span className={styles.rangeSpan}>{value[1] - value[0] + 1} years</span>
      </div>
      <canvas ref={canvas} className={styles.histogram} style={{ height: HISTOGRAM_HEIGHT }} aria-hidden="true" />
      <Slider.Root
        className={styles.slider}
        min={min}
        max={max}
        step={1}
        minStepsBetweenThumbs={0}
        value={value}
        onValueChange={(next) => onChange([next[0]!, next[1]!])}
        aria-label="Year range"
      >
        <Slider.Track className={styles.track}>
          <Slider.Range className={styles.trackRange} />
        </Slider.Track>
        <Slider.Thumb className={styles.thumb} aria-label="Start year" />
        <Slider.Thumb className={styles.thumb} aria-label="End year" />
      </Slider.Root>
    </div>
  );
}
