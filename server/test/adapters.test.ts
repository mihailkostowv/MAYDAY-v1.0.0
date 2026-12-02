import { describe, expect, it } from 'vitest';
import { asnAdapter } from '../src/ingest/adapters/asn';
import { ntsbAdapter } from '../src/ingest/adapters/ntsb';
import { officialAdapter } from '../src/ingest/adapters/official';
import { wikidataAdapter } from '../src/ingest/adapters/wikidata';
import { buildFilterSql } from '../src/lib/filters';
import { decodeCursor, encodeCursor } from '../src/lib/cursor';

describe('ntsb adapter', () => {
  const event = {
    ev_id: '20120429X00001',
    ntsb_no: 'WPR12FA001',
    ev_type: 'ACC',
    ev_date: '2012-04-29',
    ev_city: 'BOURKE',
    ev_state: '',
    ev_country: 'AUS',
    dec_latitude: '',
    dec_longitude: '',
    latitude: '300526S',
    longitude: '1455614E',
    inj_tot_f: '1',
    inj_tot_s: '0',
    inj_tot_m: '0',
    inj_tot_n: '0',
    ev_highest_injury: 'FATL',
  };
  const aircraft = [
    { ev_id: '20120429X00001', regis_no: 'VH-UWR', acft_make: 'CESSNA', acft_model: '150M', dprt_apt_id: 'YBKE' },
  ];

  it('normalises an event with its aircraft', () => {
    const result = ntsbAdapter.normalize({ event, aircraft, narrative: null });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { record } = result;
    expect(record.externalId).toBe('WPR12FA001');
    expect(record.kind).toBe('accident');
    expect(record.registration).toBe('VH-UWR');
    expect(record.aircraftType).toBe('Cessna 150M');
    expect(record.countryCode).toBe('AU');
    expect(record.locationName).toBe('Bourke');
    expect(record.fatalities).toBe(1);
    expect(record.occupants).toBe(1);
    expect(record.location?.lat).toBeCloseTo(-30.09, 2);
    expect(record.location?.lon).toBeCloseTo(145.937, 2);
    expect(record.origin?.code).toBe('YBKE');
  });

  it('treats non-fatal highest injury as zero fatalities', () => {
    const result = ntsbAdapter.normalize({
      event: { ...event, inj_tot_f: '', ev_highest_injury: 'MINR' },
      aircraft,
      narrative: null,
    });
    expect(result.ok && result.record.fatalities).toBe(0);
  });

  it('skips rows without a date', () => {
    const result = ntsbAdapter.normalize({ event: { ...event, ev_date: '' }, aircraft, narrative: null });
    expect(result.ok).toBe(false);
  });
});

describe('asn adapter', () => {
  it('maps ASN categories to kinds', () => {
    const row = {
      asn_id: '123456',
      date: '1985-06-23',
      category: 'C1',
      nature: 'Passenger',
      fatalities: '329',
      country: 'Ireland',
    };
    const result = asnAdapter.normalize(row);
    expect(result.ok && result.record.kind).toBe('attack');
    expect(result.ok && result.record.url).toBe('https://aviation-safety.net/wikibase/123456');

    const hijack = asnAdapter.normalize({ ...row, category: 'H2' });
    expect(hijack.ok && hijack.record.kind).toBe('hijacking');

    const military = asnAdapter.normalize({ ...row, category: 'C1', nature: 'Military' });
    expect(military.ok && military.record.kind).toBe('combat_loss');
  });
});

describe('official adapter', () => {
  it('reads the shared CSV layout', () => {
    const result = officialAdapter('aaib').normalize({
      report_id: 'EW/C2019/01/01',
      occurred_on: '2019-01-01',
      occurrence_class: 'Serious incident',
      registration: 'g-abcd',
      latitude: '51.47',
      longitude: '-0.45',
      coordinate_precision: 'exact',
      departure_icao: 'EGLL',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.record.kind).toBe('incident');
    expect(result.record.registration).toBe('G-ABCD');
    expect(result.record.location?.precision).toBe('exact');
    expect(result.record.origin?.code).toBe('EGLL');
  });
});

describe('wikidata adapter', () => {
  const binding = (value: string) => ({ type: 'literal', value });

  it('folds multiple SPARQL rows into one record', () => {
    const result = wikidataAdapter.normalize({
      id: 'Q123',
      rows: [
        {
          item: binding('http://www.wikidata.org/entity/Q123'),
          itemLabel: binding('Example Flight 1 crash'),
          date: binding('1966-06-03T00:00:00Z'),
          precision: binding('11'),
          coord: binding('Point(1.1932 52.7025)'),
          deaths: binding('4'),
          countryCode: binding('GB'),
          classLabel: binding('aviation accident'),
        },
        {
          item: binding('http://www.wikidata.org/entity/Q123'),
          date: binding('1966-06-03T00:00:00Z'),
          precision: binding('11'),
          startLabel: binding('Hatfield Aerodrome'),
          startCoord: binding('Point(-0.25 51.765)'),
          classLabel: binding('airliner accident'),
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.record.title).toBe('Example Flight 1 crash');
    expect(result.record.titleQuality).toBe('curated');
    expect(result.record.fatalities).toBe(4);
    expect(result.record.location).toMatchObject({ lon: 1.1932, lat: 52.7025 });
    expect(result.record.origin?.name).toBe('Hatfield Aerodrome');
    expect(result.record.url).toBe('https://www.wikidata.org/wiki/Q123');
  });

  it('keeps month-precision dates at month precision', () => {
    const result = wikidataAdapter.normalize({
      id: 'Q9',
      rows: [{ date: binding('1944-08-17T00:00:00Z'), precision: binding('10') }],
    });
    expect(result.ok && result.record).toMatchObject({ occurredOn: '1944-08-01', datePrecision: 'month' });
  });
});

describe('query helpers', () => {
  it('builds parameterised filter SQL', () => {
    const { clauses, params } = buildFilterSql({
      q: 'cessna',
      kinds: ['accident'],
      outcome: 'fatal',
      yearFrom: 1950,
      yearTo: 1960,
    });
    expect(clauses).toHaveLength(5);
    expect(params).toEqual(['cessna:*', ['accident'], 'fatal', 1950, 1961]);
    expect(clauses.join(' ')).not.toContain('cessna');
  });

  it('round-trips list cursors and rejects tampered ones', () => {
    const cursor = encodeCursor({ occurredOn: '1972-12-29', id: 401 });
    expect(decodeCursor(cursor)).toEqual({ occurredOn: '1972-12-29', id: 401 });
    expect(decodeCursor('bm90LWEtY3Vyc29y')).toBeNull();
  });
});
