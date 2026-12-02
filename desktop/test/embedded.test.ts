import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildApp,
  createAdapter,
  importOpenSkyRegistry,
  loadConfig,
  runIngest,
  type Database,
} from '@mayday/server/embedded';
import { openDatabase } from '../src/backend/openDatabase';

const migrations = path.resolve(__dirname, '..', '..', 'server', 'migrations');
const quiet = { info: () => undefined, warn: () => undefined };

let directory: string;
let db: Database;

async function ingest(source: string, files: Record<string, string> = {}, flags: Record<string, string> = {}) {
  const adapter = createAdapter(source);
  if (!adapter) throw new Error(`missing adapter ${source}`);
  return runIngest(db, adapter, { files, flags, userAgent: 'test' }, quiet);
}

describe('embedded PGlite archive', () => {
  beforeAll(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'mayday-embedded-'));
    ({ db } = await openDatabase({ dataDir: path.join(directory, 'db'), migrationsDir: migrations }));
  });

  afterAll(async () => {
    await db?.close();
    await rm(directory, { recursive: true, force: true });
  });

  it('applies the PostGIS schema', async () => {
    const result = await db.query<{ version: string }>('SELECT postgis_version() AS version');
    expect(result.rows[0]?.version).toMatch(/^3\./);
  });

  it('ingests idempotently', async () => {
    const first = await ingest('synthetic', {}, { count: '300' });
    expect(first.inserted).toBe(300);
    const second = await ingest('synthetic', {}, { count: '300' });
    expect(second.unchanged).toBe(300);
  });

  it('merges the same occurrence reported by two sources once the registry fills the gaps', async () => {
    const official = path.join(directory, 'aaib.csv');
    const curated = path.join(directory, 'asn.csv');
    const registry = path.join(directory, 'registry.csv');
    await writeFile(
      official,
      'report_id,occurred_on,occurrence_class,registration,fatalities,location,country,latitude,longitude,coordinate_precision\n' +
        'T-1,2015-03-03,Accident,G-TSTC,2,Testmoor,GB,52.0,0.0,exact\n',
    );
    await writeFile(
      curated,
      'asn_id,date,category,aircraft_type,operator,fatalities,location,country,latitude,longitude\n' +
        '1,2015-03-03,A1,Piper PA-28,Test Flying Club,2,Testmoor area,United Kingdom,52.05,0.02\n',
    );
    await writeFile(
      registry,
      "'icao24','registration','manufacturername','model','typecode','operator','built'\n" +
        "'400abc','G-TSTC','Piper Aircraft Inc','PA-28-181','P28A','Test Flying Club','1990-01-01'\n",
    );

    await ingest('aaib', { file: official });
    const second = await ingest('asn', { file: curated });
    expect(second.merged).toBe(0);
    expect(second.flagged).toBe(1);

    const result = await importOpenSkyRegistry(db, { file: registry, userAgent: 'test' }, quiet);
    expect(result.enriched).toBe(1);

    const merged = await db.query<{ source_count: number; aircraft_family: string }>(
      `SELECT e.source_count, e.aircraft_family FROM events e WHERE e.registration = 'G-TSTC'`,
    );
    expect(merged.rows).toEqual([{ source_count: 2, aircraft_family: 'piper-pa28' }]);
  });

  it('serves the API from the embedded database', async () => {
    const app = await buildApp({ config: loadConfig({ NODE_ENV: 'production', LOG_LEVEL: 'silent' }), db });
    const stats = await app.inject({ method: 'GET', url: '/api/stats' });
    expect(stats.statusCode).toBe(200);
    expect(stats.json().total).toBe(301);

    const points = await app.inject({ method: 'GET', url: '/api/points', headers: { 'accept-encoding': 'br' } });
    expect(points.statusCode).toBe(200);
    expect(points.headers['content-encoding']).toBe('br');

    const search = await app.inject({ method: 'GET', url: '/api/events?q=g-tstc' });
    const items = search.json().items as Array<{ id: number }>;
    expect(items).toHaveLength(1);

    const detail = await app.inject({ method: 'GET', url: `/api/events/${items[0]!.id}` });
    expect(detail.json().sources).toHaveLength(2);
    await app.close();
  });
});

describe('bundled archive snapshot', () => {
  let workdir: string;

  beforeAll(async () => {
    workdir = await mkdtemp(path.join(os.tmpdir(), 'mayday-snapshot-test-'));
  });

  afterAll(async () => {
    await rm(workdir, { recursive: true, force: true });
  });

  it('restores a populated archive on first launch and keeps user data afterwards', async () => {
    const source = await openDatabase({ dataDir: path.join(workdir, 'source'), migrationsDir: migrations });
    await runIngest(
      source.db,
      createAdapter('synthetic')!,
      { files: {}, flags: { count: '150' }, userAgent: 't' },
      quiet,
    );
    const archive = await source.pg.dumpDataDir('gzip');
    const snapshot = path.join(workdir, 'archive.tar.gz');
    await writeFile(snapshot, Buffer.from(await archive.arrayBuffer()));
    await source.db.close();

    const target = path.join(workdir, 'target');
    const first = await openDatabase({ dataDir: target, migrationsDir: migrations, snapshot });
    expect(first.restoredFromSnapshot).toBe(true);
    const restored = await first.db.query<{ count: number }>('SELECT count(*)::int AS count FROM events');
    expect(restored.rows[0]?.count).toBe(150);
    await first.db.query(`DELETE FROM events WHERE id IN (SELECT id FROM events ORDER BY id LIMIT 10)`);
    await first.db.close();

    const second = await openDatabase({ dataDir: target, migrationsDir: migrations, snapshot });
    expect(second.restoredFromSnapshot).toBe(false);
    const kept = await second.db.query<{ count: number }>('SELECT count(*)::int AS count FROM events');
    expect(kept.rows[0]?.count).toBe(140);
    await second.db.close();
  });
});
