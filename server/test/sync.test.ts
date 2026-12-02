import { describe, expect, it } from 'vitest';
import { planAutoSync, type SyncState } from '../src/sync/scheduler';
import { FULL_SYNC, UPDATE_SYNC } from '../src/sync/steps';

const now = new Date('2026-11-10T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const state = (overrides: Partial<SyncState>): SyncState => ({
  mode: 'weekly',
  eventCount: 1000,
  lastSyncAt: daysAgo(1),
  lastRegistryAt: daysAgo(1),
  now,
  ...overrides,
});

describe('planAutoSync', () => {
  it('builds an empty archive from every source', () => {
    expect(planAutoSync(state({ eventCount: 0 }))).toEqual(FULL_SYNC);
    expect(planAutoSync(state({ eventCount: 0, mode: 'empty' }))).toEqual(FULL_SYNC);
  });

  it('does nothing when disabled or recently synced', () => {
    expect(planAutoSync(state({ mode: 'off', eventCount: 0 }))).toBeNull();
    expect(planAutoSync(state({ lastSyncAt: daysAgo(3) }))).toBeNull();
    expect(planAutoSync(state({ mode: 'empty', lastSyncAt: daysAgo(90) }))).toBeNull();
  });

  it('updates live sources on schedule', () => {
    expect(planAutoSync(state({ lastSyncAt: daysAgo(8) }))).toEqual(UPDATE_SYNC);
    expect(planAutoSync(state({ mode: 'daily', lastSyncAt: daysAgo(1.5) }))).toEqual(UPDATE_SYNC);
    expect(planAutoSync(state({ lastSyncAt: null }))).toEqual(UPDATE_SYNC);
  });

  it('refreshes the aircraft registry monthly', () => {
    expect(planAutoSync(state({ lastSyncAt: daysAgo(8), lastRegistryAt: daysAgo(40) }))).toEqual([
      'opensky-aircraft',
      ...UPDATE_SYNC,
    ]);
  });
});
