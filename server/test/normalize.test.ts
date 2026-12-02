import { describe, expect, it } from 'vitest';
import { finalBearing, isValidCoordinate, parsePackedDms } from '../src/lib/geo';
import { toPrefixTsQuery } from '../src/lib/search';
import { identifyAircraft } from '../src/ingest/normalize/aircraft';
import { classifyKind } from '../src/ingest/normalize/classification';
import { countryName, normalizeCountry } from '../src/ingest/normalize/country';
import { parseDate, withPrecision } from '../src/ingest/normalize/date';
import { normalizeFlightNumber, normalizeRegistration, registrationKey } from '../src/ingest/normalize/identifiers';
import { titleCase, truncate } from '../src/ingest/normalize/text';

describe('parseDate', () => {
  const now = new Date('2026-06-01T00:00:00Z');

  it('parses ISO dates and timestamps', () => {
    expect(parseDate('1977-03-27', now)).toEqual({ date: '1977-03-27', precision: 'day' });
    expect(parseDate('1977-03-27T17:06:00Z', now)).toEqual({ date: '1977-03-27', precision: 'day' });
  });

  it('parses US-style dates with two and four digit years', () => {
    expect(parseDate('12/29/72 00:00:00', now)).toEqual({ date: '1972-12-29', precision: 'day' });
    expect(parseDate('01/15/09', now)).toEqual({ date: '2009-01-15', precision: 'day' });
    expect(parseDate('7/4/1985', now)).toEqual({ date: '1985-07-04', precision: 'day' });
  });

  it('parses partial dates with reduced precision', () => {
    expect(parseDate('1944-08', now)).toEqual({ date: '1944-08-01', precision: 'month' });
    expect(parseDate('1943', now)).toEqual({ date: '1943-01-01', precision: 'year' });
  });

  it('rejects impossible dates', () => {
    expect(parseDate('2001-02-30', now)).toBeNull();
    expect(parseDate('not a date', now)).toBeNull();
  });

  it('truncates to a coarser precision', () => {
    expect(withPrecision({ date: '1955-10-13', precision: 'day' }, 'month')).toEqual({
      date: '1955-10-01',
      precision: 'month',
    });
  });
});

describe('identifiers', () => {
  it('normalises registrations', () => {
    expect(normalizeRegistration(' g-arpi ')).toBe('G-ARPI');
    expect(normalizeRegistration('N 12345')).toBe('N12345');
    expect(normalizeRegistration('unknown')).toBeNull();
    expect(registrationKey('G-ARPI')).toBe(registrationKey('GARPI'));
  });

  it('normalises flight numbers', () => {
    expect(normalizeFlightNumber('ba 548')).toBe('BA548');
    expect(normalizeFlightNumber('LH-2904')).toBe('LH2904');
    expect(normalizeFlightNumber('flight')).toBeNull();
  });
});

describe('countries', () => {
  it('resolves codes, names and aliases', () => {
    expect(normalizeCountry('GB')).toBe('GB');
    expect(normalizeCountry('USA')).toBe('US');
    expect(normalizeCountry('United Kingdom')).toBe('GB');
    expect(normalizeCountry('Côte d’Ivoire')).toBe('CI');
    expect(normalizeCountry('West Germany')).toBe('DE');
    expect(normalizeCountry('UK')).toBe('GB');
    expect(normalizeCountry('Soviet Union')).toBe('SU');
    expect(normalizeCountry('Atlantis')).toBeNull();
  });

  it('names historical states', () => {
    expect(countryName('SU')).toBe('Soviet Union');
    expect(countryName('FR')).toBe('France');
  });
});

describe('identifyAircraft', () => {
  it('groups model variants into families', () => {
    expect(identifyAircraft('BOEING', '737-8AS').family).toBe('boeing-737');
    expect(identifyAircraft('B738').family).toBe('boeing-737');
    expect(identifyAircraft('Airbus A320-214').family).toBe('airbus-320');
    expect(identifyAircraft('CESSNA', '150M')).toEqual({ display: 'Cessna 150M', family: 'cessna-150' });
    expect(identifyAircraft('PIPER', 'PA-28-161').family).toBe('piper-pa28');
  });

  it('keeps unknown manufacturers readable', () => {
    expect(identifyAircraft('HOMEBUILT GYRO').display).toBe('Homebuilt Gyro');
  });
});

describe('classifyKind', () => {
  it('maps class labels to event kinds', () => {
    expect(classifyKind('aircraft hijacking')).toBe('hijacking');
    expect(classifyKind('aircraft shootdown')).toBe('combat_loss');
    expect(classifyKind('airliner bombing')).toBe('attack');
    expect(classifyKind('aviation accident')).toBe('accident');
    expect(classifyKind(null)).toBeNull();
  });
});

describe('geo', () => {
  it('parses packed DMS coordinates', () => {
    expect(parsePackedDms('364040N')).toBeCloseTo(36.6778, 3);
    expect(parsePackedDms('1124512W')).toBeCloseTo(-112.7533, 3);
    expect(parsePackedDms('9999')).toBeNull();
  });

  it('rejects null island and out-of-range values', () => {
    expect(isValidCoordinate(0, 0)).toBe(false);
    expect(isValidCoordinate(181, 10)).toBe(false);
    expect(isValidCoordinate(-0.25, 51.76)).toBe(true);
  });

  it('computes the arrival bearing', () => {
    expect(finalBearing({ lon: 0, lat: 0 }, { lon: 1, lat: 0 })).toBeCloseTo(90, 3);
    expect(finalBearing({ lon: 0, lat: 0 }, { lon: 0, lat: 1 })).toBeCloseTo(0, 3);
  });
});

describe('text', () => {
  it('title-cases capitalised source text', () => {
    expect(titleCase('SAN FRANCISCO')).toBe('San Francisco');
    expect(titleCase('ISLE OF MAN')).toBe('Isle of Man');
  });

  it('truncates on sentence boundaries when possible', () => {
    const text = 'First sentence is here. Second sentence follows and goes on for a while.';
    expect(truncate(text, 40)).toBe('First sentence is here.');
  });
});

describe('toPrefixTsQuery', () => {
  it('builds prefix queries from free text', () => {
    expect(toPrefixTsQuery('Cessna 150')).toBe('cessna:* & 150:*');
    expect(toPrefixTsQuery('VH-UWR')).toBe('vh:* & uwr:*');
    expect(toPrefixTsQuery('Zürich')).toBe('zurich:*');
    expect(toPrefixTsQuery("'; DROP TABLE events; --")).toBe('drop:* & table:* & events:*');
    expect(toPrefixTsQuery('   ')).toBeNull();
  });
});
