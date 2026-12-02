import { describe, expect, it } from 'vitest';
import { toCell, toCsvRow } from '../src/ingest/mdb';
import { cleanManufacturer, familyFromDesignator } from '../src/ingest/normalize/aircraft';
import { applyRegistryEntry, canonicalFlightNumber, registryApplies, type RegistryEntry } from '../src/ingest/registry';

const entry: RegistryEntry = {
  registrationKey: 'GEUUA',
  manufacturer: 'Airbus Industrie',
  model: 'A320-232',
  typecode: 'A320',
  operator: 'British Airways',
  built: '2001-06-01',
};

describe('registry enrichment', () => {
  it('only applies to occurrences after the airframe was built', () => {
    expect(registryApplies('2015-01-01', entry)).toBe(true);
    expect(registryApplies('1990-01-01', entry)).toBe(false);
    expect(registryApplies('2005-01-01', { built: null })).toBe(false);
    expect(registryApplies('2016-01-01', { built: null })).toBe(true);
  });

  it('fills missing fields without overriding source values', () => {
    const filled = applyRegistryEntry(
      { occurredOn: '2015-01-01', aircraftType: null, aircraftFamily: null, operator: 'Reported Operator' },
      entry,
    );
    expect(filled).toEqual({
      aircraftType: 'Airbus A320-232',
      aircraftFamily: 'airbus-320',
      operator: 'Reported Operator',
    });
  });

  it('returns nothing when the record is already complete or out of era', () => {
    expect(
      applyRegistryEntry(
        { occurredOn: '2015-01-01', aircraftType: 'Airbus A320', aircraftFamily: 'airbus-320', operator: 'BA' },
        entry,
      ),
    ).toBeNull();
    expect(
      applyRegistryEntry({ occurredOn: '1980-01-01', aircraftType: null, aircraftFamily: null, operator: null }, entry),
    ).toBeNull();
  });

  it('canonicalises ICAO flight designators to IATA', () => {
    const airlines = new Map([['BAW', 'BA']]);
    expect(canonicalFlightNumber('BAW548', airlines)).toBe('BA548');
    expect(canonicalFlightNumber('BA548', airlines)).toBe('BA548');
    expect(canonicalFlightNumber('XYZ12', airlines)).toBe('XYZ12');
    expect(canonicalFlightNumber(null, airlines)).toBeNull();
  });

  it('normalises manufacturer names and designators', () => {
    expect(cleanManufacturer('Cessna Aircraft Company')).toBe('Cessna');
    expect(cleanManufacturer('Piper Aircraft Inc.')).toBe('Piper');
    expect(familyFromDesignator('b738')).toBe('boeing-737');
    expect(familyFromDesignator('ZZZZ')).toBeNull();
  });
});

describe('Access value conversion', () => {
  it('turns typed Access values into CSV-style cells', () => {
    expect(toCell(new Date(Date.UTC(1972, 11, 29)))).toBe('1972-12-29');
    expect(toCell(3.5)).toBe('3.5');
    expect(toCell(null)).toBe('');
    expect(toCell(true)).toBe('1');
    expect(toCsvRow({ EV_ID: '2001', ev_date: new Date(Date.UTC(2001, 0, 2)) })).toEqual({
      ev_id: '2001',
      ev_date: '2001-01-02',
    });
  });
});
