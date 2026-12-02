import { describe, expect, it } from 'vitest';
import { customAdapter, rowsFromJson } from '../src/ingest/adapters/custom';
import { summaryFromResponse, wikipediaTitle } from '../src/ingest/wikipedia';

describe('wikipedia summaries', () => {
  it('extracts article titles from English Wikipedia URLs', () => {
    expect(wikipediaTitle('https://en.wikipedia.org/wiki/Example_Flight_1')).toBe('Example_Flight_1');
    expect(wikipediaTitle('https://en.wikipedia.org/wiki/Z%C3%BCrich_crash#History')).toBe('Zürich_crash');
    expect(wikipediaTitle('https://www.wikidata.org/wiki/Q1')).toBeNull();
    expect(wikipediaTitle(null)).toBeNull();
  });

  it('keeps article extracts and skips disambiguation pages', () => {
    expect(summaryFromResponse({ type: 'standard', extract: '  A  summary.\nSecond line. ' })).toBe(
      'A summary. Second line.',
    );
    expect(summaryFromResponse({ type: 'disambiguation', extract: 'May refer to' })).toBeNull();
    expect(summaryFromResponse({ type: 'standard' })).toBeNull();
  });
});

describe('custom datasets', () => {
  it('reads JSON arrays and GeoJSON points into the shared layout', () => {
    expect(rowsFromJson([{ ID: 'a1', fatalities: 3, nested: { x: 1 } }])).toEqual([{ id: 'a1', fatalities: '3' }]);
    const rows = rowsFromJson({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1.5, 52.2] }, properties: { id: 'g1' } }],
    });
    expect(rows).toEqual([{ id: 'g1', longitude: '1.5', latitude: '52.2' }]);
    expect(() => rowsFromJson({ type: 'Feature' })).toThrow();
  });

  it('normalises records with an explicit kind', () => {
    const result = customAdapter.normalize({
      id: 'c-1',
      date: '1958-02-06',
      kind: 'accident',
      title: 'Example runway overrun',
      aircraft_type: 'Airspeed Ambassador',
      latitude: '48.35',
      longitude: '11.78',
      summary: 'Example summary.',
    });
    expect(result.ok && result.record).toMatchObject({
      externalId: 'c-1',
      kind: 'accident',
      title: 'Example runway overrun',
      summary: 'Example summary.',
      location: { lon: 11.78, lat: 48.35 },
    });
  });
});
