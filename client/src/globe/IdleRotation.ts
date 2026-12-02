import type { Map as MapLibreMap } from 'maplibre-gl';

export interface IdleRotationOptions {
  degreesPerSecond: number;
  idleDelayMs: number;
  maxZoom: number;
  maxStepMs: number;
}

export const DEFAULT_IDLE_ROTATION: IdleRotationOptions = {
  degreesPerSecond: 2.4,
  idleDelayMs: 12_000,
  maxZoom: 3,
  maxStepMs: 50,
};

/**
 * Longitude change for one frame. The step is proportional to elapsed time, so the globe
 * turns at the same speed at 60, 120 or 144 Hz, and is clamped so a stalled or
 * backgrounded frame never produces a visible jump.
 */
export function rotationStep(elapsedMs: number, degreesPerSecond: number, maxStepMs: number): number {
  const clamped = Math.min(Math.max(elapsedMs, 0), maxStepMs);
  return (degreesPerSecond * clamped) / 1000;
}

/** Slowly turns the globe after a period without interaction, pausing on any input. */
export class IdleRotation {
  private frame = 0;
  private timer = 0;
  private last = 0;
  private readonly interrupt = () => this.pause();
  private readonly onVisibility = () => {
    if (document.hidden) this.stop();
    else this.schedule();
  };

  constructor(
    private readonly map: MapLibreMap,
    private readonly allowed: () => boolean,
    private readonly options: IdleRotationOptions = DEFAULT_IDLE_ROTATION,
  ) {}

  start(): void {
    const canvas = this.map.getCanvasContainer();
    for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const) {
      canvas.addEventListener(type, this.interrupt, { passive: true });
    }
    window.addEventListener('keydown', this.interrupt, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);
    this.schedule();
  }

  /** Stops rotating and restarts the idle countdown, used for input and camera flights. */
  pause(): void {
    this.stop();
    this.schedule();
  }

  destroy(): void {
    this.stop();
    const canvas = this.map.getCanvasContainer();
    for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const) {
      canvas.removeEventListener(type, this.interrupt);
    }
    window.removeEventListener('keydown', this.interrupt);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private schedule(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.begin(), this.options.idleDelayMs);
  }

  private stop(): void {
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private begin(): void {
    if (document.hidden || !this.allowed() || this.map.getZoom() > this.options.maxZoom || this.map.isMoving()) {
      this.schedule();
      return;
    }
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    if (!this.allowed() || this.map.getZoom() > this.options.maxZoom) {
      this.pause();
      return;
    }
    const step = rotationStep(now - this.last, this.options.degreesPerSecond, this.options.maxStepMs);
    this.last = now;
    const center = this.map.getCenter();
    this.map.jumpTo({ center: [center.lng - step, center.lat] });
    this.frame = requestAnimationFrame(this.tick);
  };
}
