import type { PointsPayload } from '@mayday/shared';
import { describe, expect, it } from 'vitest';
import { buildPointsIndex, filterPoints, pointById } from '../src/lib/pointsIndex';

const payload: PointsPayload = {
  version: 'test',
  count: 5,
  ids: [10, 20, 30, 40, 50],
  lon: [0, 10, 20, 30, 40],
  lat: [0, 5, 10, 15, 20],
  year: [1945, 1960, 1960, 1999, 2020],
  kind: [4, 0, 0, 2, 1],
  outcome: [0, 0, 1, 0, 2],
  heading: [-1, 90, 180, -1, 270],
  title: ['A', 'B', 'C', 'D', 'E'],
};

const index = buildPointsIndex(payload);
const all = { kinds: [], outcome: null, yearFrom: 1939, yearTo: 2026, allowedIds: null } as const;

describe('filterPoints', () => {
  it('returns every point without filters', () => {
    expect(Array.from(filterPoints(index, all).positions)).toEqual([0, 1, 2, 3, 4]);
  });

  it('applies kind, outcome, year and id filters together', () => {
    expect(Array.from(filterPoints(index, { ...all, kinds: ['accident'] }).positions)).toEqual([1, 2]);
    expect(Array.from(filterPoints(index, { ...all, outcome: 'fatal' }).positions)).toEqual([0, 1, 3]);
    expect(Array.from(filterPoints(index, { ...all, yearFrom: 1950, yearTo: 2000 }).positions)).toEqual([1, 2, 3]);
    expect(Array.from(filterPoints(index, { ...all, allowedIds: new Set([20, 50]) }).positions)).toEqual([1, 4]);
  });

  it('builds a histogram that ignores the year range', () => {
    const { histogram } = filterPoints(index, { ...all, yearFrom: 2000, yearTo: 2026 });
    expect(histogram.get(1960)).toBe(2);
    expect(histogram.get(2020)).toBe(1);
  });
});

describe('pointById', () => {
  it('looks up points by id', () => {
    expect(pointById(index, 40)).toMatchObject({ title: 'D', kind: 'hijacking', heading: null, year: 1999 });
    expect(pointById(index, 99)).toBeNull();
  });
});
