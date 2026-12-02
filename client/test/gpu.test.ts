import type { PointsPayload } from '@mayday/shared';
import { describe, expect, it } from 'vitest';
import { kindMask, outcomeMask, packInstances } from '../src/globe/EventLayer';
import { buildPointsIndex } from '../src/lib/pointsIndex';
import { buildSpatialGrid, latToMercatorY, lonToMercatorX, queryRadius } from '../src/lib/spatialGrid';

describe('GPU filter masks', () => {
  it('enables every kind and outcome when unfiltered', () => {
    expect(kindMask([])).toBe(0b111111);
    expect(outcomeMask(null)).toBe(0b111);
  });

  it('sets one bit per selected value in enum order', () => {
    expect(kindMask(['accident', 'combat_loss'])).toBe(0b010001);
    expect(outcomeMask('non_fatal')).toBe(0b010);
  });
});

describe('packInstances', () => {
  it('interleaves mercator positions and metadata', () => {
    const payload: PointsPayload = {
      version: 'v',
      count: 2,
      ids: [1, 2],
      lon: [-180, 0],
      lat: [0, 0],
      year: [1950, 2001],
      kind: [0, 3],
      outcome: [0, 2],
      heading: [-1, 90],
      title: ['a', 'b'],
    };
    const { mercator, meta } = packInstances(buildPointsIndex(payload));
    expect(Array.from(mercator)).toEqual([0, 0.5, 0.5, 0.5]);
    expect(Array.from(meta)).toEqual([1950, 0, 0, 0, 2001, 3, 2, 90]);
  });
});

describe('spatial grid', () => {
  const lon = [0, 0.01, 10, 179.99, -179.99];
  const lat = [0, 0.01, 10, 5, 5];
  const grid = buildSpatialGrid(lon, lat, 64);

  it('projects to web mercator', () => {
    expect(lonToMercatorX(180)).toBe(1);
    expect(latToMercatorY(0)).toBeCloseTo(0.5, 12);
    expect(latToMercatorY(85.051129)).toBeCloseTo(0, 5);
  });

  it('finds items within a radius', () => {
    const found: number[] = [];
    queryRadius(grid, lonToMercatorX(0), latToMercatorY(0), 0.001, (item) => found.push(item));
    expect(found.sort()).toEqual([0, 1]);
  });

  it('wraps across the antimeridian', () => {
    const found: number[] = [];
    queryRadius(grid, lonToMercatorX(180), latToMercatorY(5), 0.001, (item) => found.push(item));
    expect(found.sort()).toEqual([3, 4]);
  });

  it('indexes every item exactly once', () => {
    expect(Array.from(grid.items).sort()).toEqual([0, 1, 2, 3, 4]);
  });
});
