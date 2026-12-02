import { parseArgs } from 'node:util';
import { config } from '../config';
import { db } from '../db/connection';
import { createAdapter, SOURCE_COMMANDS } from './adapters';
import { crossReferenceEvents } from './dedupe/crossReference';
import { resolveAllEvents, resolveEvents } from './dedupe/resolve';
import { importAirports, purgeSource } from './importAirports';
import { runIngest } from './pipeline';
import { importOpenSkyRegistry } from './registry';
import { FULL_SYNC, isSyncStep, runSyncPlan, STEP_LABELS, type SyncStep } from '../sync/steps';

const FILE_OPTIONS = ['file', 'events', 'aircraft', 'narratives', 'mdb', 'zip'] as const;
const FLAG_OPTIONS = ['from', 'to', 'count', 'seed', 'dataset', 'url', 'cache-dir'] as const;

const log = {
  info: (message: string) => console.log(message),
  warn: (message: string) => console.warn(message),
};

function usage(): string {
  return [
    'Usage: npm run ingest -- <command> [options]',
    '',
    'Accident sources:',
    '  ntsb       [--dataset avall,pre2008]   Download the official NTSB database',
    '             [--mdb avall.mdb | --zip avall.zip | --events events.csv --aircraft aircraft.csv]',
    '  wikidata   [--from 1939] [--to 2026] [--file saved-sparql-result.json]',
    '  asn        --file asn-export.csv       Licensed Aviation Safety Network export',
    '  aaib | bea | tsb | atsb  --file occurrences.csv',
    '  custom     --file dataset.csv | dataset.json | dataset.geojson',
    '  synthetic  [--count 30000] [--seed 1939]',
    '',
    'Reference data:',
    '  airports          --file airports.csv              OurAirports, for route geocoding',
    '  opensky-aircraft  [--file aircraftDatabase.csv | --url <csv>]  Aircraft registry enrichment',
    '',
    'Maintenance:',
    '  sync [steps]      Run every free source in order (airports, opensky-aircraft, wikidata, wikipedia-summaries, ntsb, ntsb-pre2008)',
    '  dedupe            Cross-reference every event against the rest of the archive',
    '  resolve           Recompute every canonical event from its source records',
    '  purge <source>    Remove all records of a source',
    '',
    `Sources: ${SOURCE_COMMANDS.join(', ')}`,
  ].join('\n');
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries([...FILE_OPTIONS, ...FLAG_OPTIONS].map((name) => [name, { type: 'string' as const }])),
  });
  const [command, argument] = positionals;
  const options = values as Record<string, string | undefined>;

  if (!command || command === 'help') {
    console.log(usage());
    return;
  }

  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());

  switch (command) {
    case 'airports':
      if (!options.file) throw new Error('airports requires --file <airports.csv>');
      await importAirports(db, options.file, log.info);
      return;
    case 'opensky-aircraft':
      await importOpenSkyRegistry(
        db,
        {
          file: options.file,
          url: options.url,
          cacheDir: options['cache-dir'],
          userAgent: config.INGEST_USER_AGENT,
          signal: controller.signal,
        },
        log,
      );
      return;
    case 'sync': {
      const steps = argument ? argument.split(',').map((step) => step.trim()) : [...FULL_SYNC];
      const invalid = steps.filter((step) => !isSyncStep(step));
      if (invalid.length > 0) throw new Error(`Unknown sync steps: ${invalid.join(', ')}`);
      const report = await runSyncPlan(steps as SyncStep[], {
        db,
        userAgent: config.INGEST_USER_AGENT,
        cacheDir: options['cache-dir'],
        signal: controller.signal,
        log,
        onStep: (step, index) => log.info(`sync: [${index + 1}/${steps.length}] ${STEP_LABELS[step]}`),
      });
      if (report.failed.length > 0) process.exitCode = 2;
      return;
    }
    case 'dedupe':
      await crossReferenceEvents(db, log, { signal: controller.signal }).then((result) =>
        log.info(
          `dedupe: ${result.pairs} candidate pairs, ${result.merged} merged, ${result.flagged} queued for review`,
        ),
      );
      return;
    case 'resolve':
      await resolveAllEvents(db, log.info);
      return;
    case 'purge': {
      if (!argument) throw new Error('purge requires a source code, e.g. "purge synthetic"');
      const remaining = await purgeSource(db, argument, log.info);
      if (remaining.length > 0) await db.transaction((tx) => resolveEvents(tx, remaining));
      return;
    }
  }

  const adapter = createAdapter(command);
  if (!adapter) throw new Error(`Unknown command "${command}"\n\n${usage()}`);

  const files: Record<string, string> = {};
  const flags: Record<string, string> = {};
  for (const name of FILE_OPTIONS) if (options[name]) files[name] = options[name]!;
  for (const name of FLAG_OPTIONS) if (options[name]) flags[name === 'cache-dir' ? 'cacheDir' : name] = options[name]!;

  await runIngest(
    db,
    adapter,
    { files, flags, userAgent: config.INGEST_USER_AGENT, signal: controller.signal, log },
    log,
  );
}

main()
  .then(() => db.close())
  .catch(async (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    await db.close();
    process.exit(1);
  });
