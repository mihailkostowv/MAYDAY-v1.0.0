import { describe, expect, it } from 'vitest';
import { boundsOf, greatCircle } from '../src/lib/geodesic';

describe('greatCircle', () => {
  it('starts and ends at the given points', () => {
    const line = greatCircle([-0.25, 51.765], [1.1932, 52.7025], 16);
    expect(line).toHaveLength(17);
    expect(line[0]![0]).toBeCloseTo(-0.25, 6);
    expect(line.at(-1)![1]).toBeCloseTo(52.7025, 6);
  });

  it('stays continuous across the antimeridian', () => {
    const line = greatCircle([170, 10], [-170, 12], 32);
    for (let i = 1; i < line.length; i += 1) {
      expect(Math.abs(line[i]![0] - line[i - 1]![0])).toBeLessThan(5);
    }
    expect(line.at(-1)![0]).toBeCloseTo(190, 4);
  });

  it('bows towards the pole on long east-west routes', () => {
    const line = greatCircle([-74, 40.6], [2.5, 49], 32);
    const peak = Math.max(...line.map(([, lat]) => lat));
    expect(peak).toBeGreaterThan(50);
  });

  it('returns the endpoints for coincident points', () => {
    expect(greatCircle([5, 5], [5, 5])).toEqual([
      [5, 5],
      [5, 5],
    ]);
  });
});

describe('boundsOf', () => {
  it('computes the bounding box', () => {
    expect(
      boundsOf([
        [1, 2],
        [-3, 8],
        [4, -1],
      ]),
    ).toEqual([
      [-3, -1],
      [4, 8],
    ]);
  });
});
