import { describe, expect, it } from 'vitest';
import { selectionScale, SELECTION_ANIMATION_MS } from '../src/globe/EventLayer';
import { rotationStep } from '../src/globe/IdleRotation';
import { estimateRefreshRate, summariseFrames } from '../src/lib/frameMonitor';

describe('idle rotation', () => {
  it('turns at the same angular speed regardless of refresh rate', () => {
    const second = (hz: number) =>
      Array.from({ length: hz }, () => rotationStep(1000 / hz, 2.4, 50)).reduce((a, b) => a + b);
    expect(second(60)).toBeCloseTo(2.4, 9);
    expect(second(120)).toBeCloseTo(2.4, 9);
    expect(second(144)).toBeCloseTo(2.4, 9);
  });

  it('clamps long frames so the globe never jumps', () => {
    expect(rotationStep(5000, 2.4, 50)).toBeCloseTo(0.12, 9);
    expect(rotationStep(-4, 2.4, 50)).toBe(0);
  });
});

describe('frame statistics', () => {
  it('detects common refresh rates', () => {
    expect(estimateRefreshRate(16.7)).toBe(60);
    expect(estimateRefreshRate(8.33)).toBe(120);
    expect(estimateRefreshRate(6.94)).toBe(144);
  });

  it('counts frames that miss the refresh budget', () => {
    const intervals = [...Array.from({ length: 98 }, () => 8.33), 25, 30];
    const stats = summariseFrames(intervals);
    expect(stats.refreshRate).toBe(120);
    expect(stats.dropped).toBeCloseTo(0.02, 5);
    expect(stats.fps).toBeGreaterThan(110);
  });
});

describe('selection animation', () => {
  it('pops in with an overshoot and settles at full size', () => {
    expect(selectionScale(0)).toBeCloseTo(0.55, 5);
    const peak = Math.max(...Array.from({ length: 40 }, (_, i) => selectionScale((i / 40) * SELECTION_ANIMATION_MS)));
    expect(peak).toBeGreaterThan(1.02);
    expect(selectionScale(SELECTION_ANIMATION_MS)).toBeCloseTo(1, 5);
    expect(selectionScale(10_000)).toBeCloseTo(1, 5);
  });
});
