import { readFile } from 'node:fs/promises';
import { describeNetworkError } from '../download';
import { ARCHIVE_START_YEAR } from '@mayday/shared';
import { isValidCoordinate } from '../../lib/geo';
import { identifyAircraft } from '../normalize/aircraft';
import { classifyKind } from '../normalize/classification';
import { normalizeCountry } from '../normalize/country';
import { parseDate, withPrecision } from '../normalize/date';
import { normalizeAirportCode, normalizeRegistration } from '../normalize/identifiers';
import { clean, toInteger } from '../normalize/text';
import { accept, skip, type NormalizeResult, type SourceAdapter } from '../types';

const ENDPOINT = 'https://query.wikidata.org/sparql';
const AVIATION_ACCIDENT = 'Q744913';
const WINDOW_YEARS = 4;
const MAX_ATTEMPTS = 4;

interface Binding {
  type: string;
  value: string;
}

type SparqlRow = Record<string, Binding | undefined>;

export interface WikidataItem {
  id: string;
  rows: SparqlRow[];
}

function query(fromYear: number, toYear: number): string {
  return `
SELECT ?item ?itemLabel ?date ?precision ?coord ?deaths ?countryCode ?aircraftLabel ?operatorLabel
       ?registration ?classLabel ?startLabel ?startCoord ?startIcao ?destLabel ?destCoord ?destIcao ?article
WHERE {
  ?item wdt:P31/wdt:P279* wd:${AVIATION_ACCIDENT} ;
        p:P585/psv:P585 [ wikibase:timeValue ?date ; wikibase:timePrecision ?precision ] .
  FILTER(?date >= "${fromYear}-01-01T00:00:00Z"^^xsd:dateTime && ?date < "${toYear + 1}-01-01T00:00:00Z"^^xsd:dateTime)
  OPTIONAL { ?item wdt:P625 ?coord }
  OPTIONAL { ?item wdt:P1120 ?deaths }
  OPTIONAL { ?item wdt:P17 ?country . ?country wdt:P297 ?countryCode }
  OPTIONAL { ?item wdt:P121 ?aircraft }
  OPTIONAL { ?item wdt:P137 ?operator }
  OPTIONAL { ?item wdt:P426 ?registration }
  OPTIONAL { ?item wdt:P31 ?class }
  OPTIONAL { ?item wdt:P1427 ?start . ?start wdt:P625 ?startCoord . OPTIONAL { ?start wdt:P239 ?startIcao } }
  OPTIONAL { ?item wdt:P1444 ?dest . ?dest wdt:P625 ?destCoord . OPTIONAL { ?dest wdt:P239 ?destIcao } }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}`;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWindow(
  fromYear: number,
  toYear: number,
  userAgent: string,
  signal?: AbortSignal,
): Promise<SparqlRow[]> {
  const body = new URLSearchParams({ query: query(fromYear, toYear), format: 'json' });
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/sparql-results+json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': userAgent,
      },
      body,
      signal,
    }).catch((error: unknown) => {
      throw new Error(`Could not reach query.wikidata.org: ${describeNetworkError(error)}`, { cause: error });
    });
    if (response.ok) {
      const json = (await response.json()) as { results: { bindings: SparqlRow[] } };
      return json.results.bindings;
    }
    if (attempt >= MAX_ATTEMPTS || (response.status < 500 && response.status !== 429)) {
      throw new Error(`Wikidata query ${fromYear}-${toYear} failed with HTTP ${response.status}`);
    }
    const retryAfter = Number(response.headers.get('retry-after'));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2 ** attempt * 1000);
  }
}

function groupRows(rows: SparqlRow[]): WikidataItem[] {
  const items = new Map<string, SparqlRow[]>();
  for (const row of rows) {
    const uri = row.item?.value;
    if (!uri) continue;
    const id = uri.slice(uri.lastIndexOf('/') + 1);
    const list = items.get(id);
    if (list) list.push(row);
    else items.set(id, [row]);
  }
  return [...items].map(([id, grouped]) => ({ id, rows: grouped }));
}

function first(rows: SparqlRow[], key: string): string | null {
  for (const row of rows) {
    const value = row[key]?.value;
    if (value) return value;
  }
  return null;
}

function all(rows: SparqlRow[], key: string): string[] {
  return [...new Set(rows.map((row) => row[key]?.value).filter((value): value is string => Boolean(value)))];
}

function parseWktPoint(value: string | null): { lon: number; lat: number } | null {
  if (!value) return null;
  const match = /Point\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(value);
  if (!match) return null;
  const lon = Number(match[1]);
  const lat = Number(match[2]);
  return isValidCoordinate(lon, lat) ? { lon, lat } : null;
}

const isEntityId = (label: string | null) => (label && /^Q\d+$/.test(label) ? null : label);

/**
 * Queries Wikidata for every item classified (directly or via subclasses) as an
 * aviation accident. Pass `--file` with a saved SPARQL JSON result to ingest offline.
 */
export const wikidataAdapter: SourceAdapter<WikidataItem> = {
  source: 'wikidata',
  description: 'Wikidata SPARQL endpoint, queried in year windows (optional --file, --from, --to)',

  async *read({ files, flags, userAgent, signal }) {
    if (files.file) {
      const json = JSON.parse(await readFile(files.file, 'utf8')) as { results: { bindings: SparqlRow[] } };
      yield* groupRows(json.results.bindings);
      return;
    }
    const from = Number(flags.from ?? ARCHIVE_START_YEAR);
    const to = Number(flags.to ?? new Date().getUTCFullYear());
    for (let year = from; year <= to; year += WINDOW_YEARS) {
      const rows = await fetchWindow(year, Math.min(year + WINDOW_YEARS - 1, to), userAgent, signal);
      yield* groupRows(rows);
      await sleep(750);
    }
  },

  normalize(item): NormalizeResult {
    const { rows } = item;
    const parsed = parseDate(first(rows, 'date')?.slice(0, 10));
    if (!parsed) return skip('missing point in time');
    const precisionCode = Number(first(rows, 'precision'));
    if (precisionCode < 9) return skip('date precision coarser than a year');
    const date = withPrecision(parsed, precisionCode >= 11 ? 'day' : precisionCode === 10 ? 'month' : 'year');

    const title = isEntityId(clean(first(rows, 'itemLabel')));
    const coordinate = parseWktPoint(first(rows, 'coord'));
    const aircraft = identifyAircraft(isEntityId(clean(first(rows, 'aircraftLabel'))));
    const classes = all(rows, 'classLabel').join(' ');
    const start = parseWktPoint(first(rows, 'startCoord'));
    const destination = parseWktPoint(first(rows, 'destCoord'));
    const deaths = all(rows, 'deaths')
      .map(toInteger)
      .filter((value): value is number => value !== null);
    const registrations = all(rows, 'registration');

    return accept({
      externalId: item.id,
      title,
      titleQuality: title ? 'curated' : 'generated',
      occurredOn: date.date,
      datePrecision: date.precision,
      kind: classifyKind(classes, title) ?? 'accident',
      fatalities: deaths.length > 0 ? Math.max(...deaths) : null,
      injuries: null,
      occupants: null,
      registration: registrations.length === 1 ? normalizeRegistration(registrations[0]) : null,
      aircraftType: aircraft.display,
      aircraftFamily: aircraft.family,
      operator: isEntityId(clean(first(rows, 'operatorLabel'))),
      flightNumber: null,
      countryCode: normalizeCountry(first(rows, 'countryCode')),
      locationName: null,
      location: coordinate ? { ...coordinate, precision: 'approximate' } : null,
      nearestAirportCode: null,
      headingDeg: null,
      origin: start
        ? {
            name: isEntityId(clean(first(rows, 'startLabel'))),
            code: normalizeAirportCode(first(rows, 'startIcao')),
            ...start,
          }
        : null,
      destination: destination
        ? {
            name: isEntityId(clean(first(rows, 'destLabel'))),
            code: normalizeAirportCode(first(rows, 'destIcao')),
            ...destination,
          }
        : null,
      summary: null,
      url: first(rows, 'article') ?? `https://www.wikidata.org/wiki/${item.id}`,
      payload: { id: item.id, classes: all(rows, 'classLabel') },
    });
  },
};
