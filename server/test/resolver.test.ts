import { describe, expect, it } from 'vitest';
import { resolveCanonical, type ResolverRecord } from '../src/ingest/dedupe/resolver';

const record = (overrides: Partial<ResolverRecord> = {}): ResolverRecord => ({
  reliability: 3,
  retrievedAt: new Date('2026-01-01T00:00:00Z'),
  title: null,
  titleQuality: 'generated',
  occurredOn: '1972-12-29',
  datePrecision: 'day',
  kind: 'accident',
  fatalities: null,
  injuries: null,
  occupants: null,
  registration: null,
  aircraftType: null,
  aircraftFamily: null,
  operator: null,
  flightNumber: null,
  countryCode: 'US',
  locationName: null,
  lon: null,
  lat: null,
  coordPrecision: null,
  headingDeg: null,
  originName: null,
  originCode: null,
  originLon: null,
  originLat: null,
  destinationName: null,
  destinationCode: null,
  destinationLon: null,
  destinationLat: null,
  summary: null,
  url: null,
  ...overrides,
});

describe('resolveCanonical', () => {
  it('prefers official values over community values', () => {
    const event = resolveCanonical([
      record({ reliability: 3, fatalities: 99, operator: 'Community Operator' }),
      record({ reliability: 5, fatalities: 101, operator: 'Official Operator' }),
    ]);
    expect(event.fatalities).toBe(101);
    expect(event.operator).toBe('Official Operator');
    expect(event.outcome).toBe('fatal');
    expect(event.sourceCount).toBe(2);
  });

  it('keeps a curated title over a more reliable generated one', () => {
    const event = resolveCanonical([
      record({ reliability: 5, registration: 'N310EA', locationName: 'Miami, FL' }),
      record({ reliability: 3, title: 'Eastern Air Lines Flight 401', titleQuality: 'curated' }),
    ]);
    expect(event.title).toBe('Eastern Air Lines Flight 401');
  });

  it('generates a descriptive title when no source supplies one', () => {
    const event = resolveCanonical([record({ registration: 'VH-UWR', locationName: 'Bourke, NSW' })]);
    expect(event.title).toBe('VH-UWR accident near Bourke');
  });

  it('chooses the most precise coordinates', () => {
    const event = resolveCanonical([
      record({ reliability: 5, lon: -80.6, lat: 25.9, coordPrecision: 'approximate' }),
      record({ reliability: 3, lon: -80.5953, lat: 25.8647, coordPrecision: 'exact' }),
    ]);
    expect(event.lon).toBeCloseTo(-80.5953);
    expect(event.coordPrecision).toBe('exact');
  });

  it('prefers a specific occurrence type reported by a credible source', () => {
    const event = resolveCanonical([
      record({ reliability: 5, kind: 'accident' }),
      record({ reliability: 4, kind: 'hijacking' }),
    ]);
    expect(event.kind).toBe('hijacking');
  });

  it('derives an icon heading from the route when none is reported', () => {
    const event = resolveCanonical([
      record({
        lon: 1.1932,
        lat: 52.7025,
        coordPrecision: 'exact',
        originName: 'Hatfield Aerodrome',
        originLon: -0.25,
        originLat: 51.765,
      }),
    ]);
    expect(event.headingBasis).toBe('route');
    expect(event.headingDeg).toBeGreaterThan(30);
    expect(event.headingDeg).toBeLessThan(60);
    expect(event.originName).toBe('Hatfield Aerodrome');
    expect(event.routeBasis).toBe('approximate');
  });

  it('drops routes whose origin coincides with the event position', () => {
    const event = resolveCanonical([
      record({ lon: 10, lat: 50, coordPrecision: 'exact', originName: 'Field', originLon: 10.001, originLat: 50.001 }),
    ]);
    expect(event.originName).toBeNull();
    expect(event.headingDeg).toBeNull();
  });

  it('uses a reported heading over a route estimate', () => {
    const event = resolveCanonical([
      record({
        lon: 1,
        lat: 52,
        coordPrecision: 'exact',
        headingDeg: 270,
        originName: 'X',
        originLon: -1,
        originLat: 51,
      }),
    ]);
    expect(event.headingDeg).toBe(270);
    expect(event.headingBasis).toBe('reported');
  });

  it('indexes registrations in compact and split form', () => {
    const event = resolveCanonical([record({ registration: 'G-ARPI' })]);
    expect(event.searchText).toContain('garpi');
    expect(event.searchText).toContain('arpi');
  });

  it('raises confidence with corroborating sources', () => {
    const single = resolveCanonical([record({ reliability: 5, lon: 1, lat: 1, coordPrecision: 'exact' })]);
    const corroborated = resolveCanonical([
      record({ reliability: 5, lon: 1, lat: 1, coordPrecision: 'exact' }),
      record({ reliability: 4 }),
      record({ reliability: 3 }),
    ]);
    expect(corroborated.confidence).toBeGreaterThan(single.confidence);
    expect(corroborated.confidence).toBeLessThanOrEqual(1);
  });
});
