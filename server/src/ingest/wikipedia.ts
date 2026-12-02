import type { Database } from '../db/database';
import { resolveEvents } from './dedupe/resolve';
import { describeNetworkError } from './download';
import { truncate } from './normalize/text';

const SUMMARY_ENDPOINT = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const ARTICLE_PREFIX = 'https://en.wikipedia.org/wiki/';
const MAX_ATTEMPTS = 6;

/** Extracts the article title from an English Wikipedia URL, or returns null for other URLs. */
export function wikipediaTitle(url: string | null): string | null {
  if (!url || !url.startsWith(ARTICLE_PREFIX)) return null;
  const raw = url.slice(ARTICLE_PREFIX.length).split('#')[0]!;
  try {
    const title = decodeURIComponent(raw);
    return title.length > 0 ? title : null;
  } catch {
    return null;
  }
}

/** Turns a page-summary response into a stored summary, skipping disambiguation pages. */
export function summaryFromResponse(body: { type?: string; extract?: string }): string | null {
  if (body.type === 'disambiguation') return null;
  const text = body.extract?.replace(/\s+/g, ' ').trim();
  return text ? truncate(text, 1600) : null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchSummary(title: string, userAgent: string, signal?: AbortSignal): Promise<string | null> {
  const url = `${SUMMARY_ENDPOINT}${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`;
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, {
      headers: { 'User-Agent': userAgent, Accept: 'application/json' },
      signal,
    }).catch((error: unknown) => {
      throw new Error(`Could not reach en.wikipedia.org: ${describeNetworkError(error)}`, { cause: error });
    });
    if (response.ok) return summaryFromResponse((await response.json()) as { type?: string; extract?: string });
    if (response.status === 404) return null;
    if (attempt >= MAX_ATTEMPTS || (response.status !== 429 && response.status < 500)) {
      throw new Error(`Wikipedia summary for "${title}" failed with HTTP ${response.status}`);
    }
    await sleep(2 ** attempt * 500);
  }
}

export interface SummaryOptions {
  userAgent: string;
  signal?: AbortSignal;
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Fills the summary of every Wikidata record that links to an English Wikipedia article
 * with that article's lead section, through Wikimedia's public page-summary API. Records
 * keep their summary across re-syncs until their Wikidata entry changes.
 */
export async function enrichWikipediaSummaries(
  db: Database,
  options: SummaryOptions,
  log: { info(message: string): void; warn(message: string): void },
): Promise<number> {
  const rows = (
    await db.query<{ id: number; event_id: number | null; url: string }>(
      `SELECT r.id, r.event_id, r.url
       FROM source_records r JOIN sources s ON s.id = r.source_id
       WHERE s.code = 'wikidata' AND r.summary IS NULL AND r.url LIKE 'https://en.wikipedia.org/wiki/%'
       ORDER BY r.id`,
    )
  ).rows;
  if (rows.length === 0) return 0;

  const touched = new Set<number>();
  let next = 0;
  let done = 0;
  let filled = 0;
  let failures = 0;

  const worker = async () => {
    while (next < rows.length) {
      if (options.signal?.aborted) throw new Error('Sync cancelled');
      const row = rows[next++]!;
      const title = wikipediaTitle(row.url);
      try {
        const summary = title ? await fetchSummary(title, options.userAgent, options.signal) : null;
        if (summary) {
          await db.query('UPDATE source_records SET summary = $2 WHERE id = $1', [row.id, summary]);
          if (row.event_id !== null) touched.add(row.event_id);
          filled += 1;
        }
      } catch (error) {
        failures += 1;
        if (failures > 25 && filled === 0) throw error;
      }
      done += 1;
      if (done % 50 === 0) options.onProgress?.(done, rows.length);
    }
  };

  await Promise.all(Array.from({ length: options.concurrency ?? 2 }, worker));

  const ids = [...touched];
  for (let offset = 0; offset < ids.length; offset += 500) {
    await db.transaction((tx) => resolveEvents(tx, ids.slice(offset, offset + 500)));
  }
  log.info(`wikipedia: added ${filled} summaries${failures > 0 ? `, ${failures} requests failed` : ''}`);
  return filled;
}
