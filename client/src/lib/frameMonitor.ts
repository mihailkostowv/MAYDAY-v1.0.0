const COMMON_REFRESH_RATES = [60, 75, 90, 100, 120, 144, 165, 240];

export interface FrameStats {
  fps: number;
  refreshRate: number;
  p50: number;
  p95: number;
  p99: number;
  dropped: number;
}

/** Snaps a measured frame interval to the nearest common display refresh rate. */
export function estimateRefreshRate(medianIntervalMs: number): number {
  const measured = 1000 / medianIntervalMs;
  return COMMON_REFRESH_RATES.reduce((best, rate) =>
    Math.abs(rate - measured) < Math.abs(best - measured) ? rate : best,
  );
}

function percentile(sorted: Float64Array, fraction: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]!;
}

/** Summarises frame intervals: frames longer than 1.5 refresh periods count as dropped. */
export function summariseFrames(intervals: ArrayLike<number>): FrameStats {
  const sorted = Float64Array.from(intervals).sort();
  if (sorted.length === 0) return { fps: 0, refreshRate: 0, p50: 0, p95: 0, p99: 0, dropped: 0 };
  const total = sorted.reduce((sum, value) => sum + value, 0);
  const p50 = percentile(sorted, 0.5);
  const refreshRate = estimateRefreshRate(p50);
  const budget = (1000 / refreshRate) * 1.5;
  let dropped = 0;
  for (const value of sorted) if (value > budget) dropped += 1;
  return {
    fps: (sorted.length * 1000) / total,
    refreshRate,
    p50,
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    dropped: dropped / sorted.length,
  };
}

/** Records `requestAnimationFrame` intervals in a fixed ring buffer. */
export class FrameMonitor {
  private readonly samples: Float64Array;
  private count = 0;
  private cursor = 0;
  private last = 0;
  private frame = 0;

  constructor(capacity = 480) {
    this.samples = new Float64Array(capacity);
  }

  start(): void {
    this.last = performance.now();
    const tick = (now: number) => {
      const interval = now - this.last;
      this.last = now;
      if (interval < 1000) {
        this.samples[this.cursor] = interval;
        this.cursor = (this.cursor + 1) % this.samples.length;
        this.count = Math.min(this.count + 1, this.samples.length);
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
  }

  stats(): FrameStats {
    return summariseFrames(this.samples.subarray(0, this.count));
  }
}
