import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { formatInteger } from '../../lib/format';
import {
  AUTO_SYNC_ID,
  desktop,
  type ArchiveSettings,
  type ImportRequest,
  type ImportStatus,
} from '../../services/desktop';
import { useImportStore } from '../../state/importStore';
import { Disclosure } from '../ui/Disclosure';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';
import { dismiss, springs } from '../ui/motion';
import styles from './DataSourcesSheet.module.css';

interface SourceDefinition {
  key: string;
  title: string;
  publisher: string;
  description: string;
  request: ImportRequest;
  fileFilters?: Array<{ name: string; extensions: string[] }>;
}

const SOURCES: SourceDefinition[] = [
  {
    key: 'airports',
    title: 'Airports',
    publisher: 'OurAirports · public domain',
    description: 'Reference data used to place departure airports and draw approximate routes. Import this first.',
    request: { kind: 'airports' },
    fileFilters: [{ name: 'OurAirports CSV', extensions: ['csv'] }],
  },
  {
    key: 'wikidata',
    title: 'Wikidata',
    publisher: 'Wikimedia · CC0',
    description: 'Notable accidents, hijackings and shootdowns with coordinates, routes and Wikipedia links.',
    request: { kind: 'wikidata' },
  },
  {
    key: 'ntsb',
    title: 'NTSB, 2008 to present',
    publisher: 'US National Transportation Safety Board · public domain',
    description: 'The official US investigation database. Downloads and reads the avall archive directly.',
    request: { kind: 'ntsb' },
    fileFilters: [{ name: 'NTSB database', extensions: ['zip', 'mdb'] }],
  },
  {
    key: 'ntsb-pre2008',
    title: 'NTSB, earlier years',
    publisher: 'US National Transportation Safety Board · public domain',
    description: 'Adds the Pre2008 archive. Records from both archives are matched against the rest of the collection.',
    request: { kind: 'ntsb-pre2008' },
    fileFilters: [{ name: 'NTSB database', extensions: ['zip', 'mdb'] }],
  },
  {
    key: 'opensky-aircraft',
    title: 'OpenSky aircraft registry',
    publisher: 'OpenSky Network',
    description:
      'Fills in aircraft type and operator from registrations and maps airline codes, which helps link records across sources.',
    request: { kind: 'opensky-aircraft' },
    fileFilters: [{ name: 'Aircraft database CSV', extensions: ['csv'] }],
  },
];

const CSV_SOURCES = [
  { value: 'custom', label: 'Custom dataset (CSV, JSON or GeoJSON)' },
  { value: 'asn', label: 'Aviation Safety Network (licensed export)' },
  { value: 'aaib', label: 'AAIB (United Kingdom)' },
  { value: 'bea', label: 'BEA (France)' },
  { value: 'tsb', label: 'TSB (Canada)' },
  { value: 'atsb', label: 'ATSB (Australia)' },
];

function StatusLine({ status, onCancel }: { status: ImportStatus | undefined; onCancel: () => void }) {
  if (!status) return null;
  const running = status.state === 'running';
  return (
    <motion.div
      className={clsx(styles.status, styles[status.state])}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      transition={springs.panel}
    >
      {running && <span className={styles.progress} aria-hidden="true" />}
      {status.state === 'succeeded' && <Icon name="check" size={14} />}
      <span className={styles.statusText}>
        {running
          ? `${status.stage}${status.processed > 0 ? ` · ${formatInteger(status.processed)}` : ''}`
          : status.state === 'succeeded'
            ? (status.message ?? 'Import complete')
            : (status.message ?? 'Import stopped')}
      </span>
      {running && (
        <button type="button" className={styles.cancel} onClick={onCancel}>
          Cancel
        </button>
      )}
    </motion.div>
  );
}

function useImport(key: string) {
  const status = useImportStore((state) => state.byKey[key]);
  const track = useImportStore((state) => state.track);
  const start = async (request: ImportRequest) => {
    if (!desktop) return;
    const id = await desktop.startImport(request);
    track(key, id, request.kind);
  };
  const cancel = () => {
    if (status && desktop) void desktop.cancelImport(status.id);
  };
  return { status, running: status?.state === 'running', start, cancel };
}

function SourceRow({ source }: { source: SourceDefinition }) {
  const { status, running, start, cancel } = useImport(source.key);
  const chooseFile = async () => {
    if (!desktop || !source.fileFilters) return;
    const file = await desktop.chooseFile(source.fileFilters);
    if (file) await start({ ...source.request, file });
  };
  return (
    <li className={styles.source}>
      <div className={styles.sourceHeader}>
        <div className={styles.sourceText}>
          <span className={styles.sourceTitle}>{source.title}</span>
          <span className={styles.publisher}>{source.publisher}</span>
        </div>
        <div className={styles.actions}>
          {source.fileFilters && (
            <button type="button" className={styles.secondary} disabled={running} onClick={() => void chooseFile()}>
              From file
            </button>
          )}
          <button
            type="button"
            className={styles.primary}
            disabled={running}
            onClick={() => void start(source.request)}
          >
            <Icon name="download" size={14} />
            Import
          </button>
        </div>
      </div>
      <p className={styles.description}>{source.description}</p>
      <AnimatePresence initial={false}>
        {status && <StatusLine key={status.id} status={status} onCancel={cancel} />}
      </AnimatePresence>
    </li>
  );
}

function CsvRow() {
  const [source, setSource] = useState('custom');
  const { status, running, start, cancel } = useImport('csv');
  const choose = async () => {
    if (!desktop) return;
    const file = await desktop.chooseFile(
      source === 'custom'
        ? [{ name: 'Dataset', extensions: ['csv', 'json', 'geojson'] }]
        : [{ name: 'CSV file', extensions: ['csv'] }],
    );
    if (file) await start({ kind: 'csv', source, file });
  };
  return (
    <li className={styles.source}>
      <div className={styles.sourceHeader}>
        <div className={styles.sourceText}>
          <span className={styles.sourceTitle}>Add a dataset</span>
          <span className={styles.publisher}>Your own records, licensed exports and agency occurrence lists</span>
        </div>
        <div className={styles.actions}>
          <select
            className={styles.select}
            value={source}
            aria-label="Source of the CSV file"
            onChange={(event) => setSource(event.target.value)}
          >
            {CSV_SOURCES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button type="button" className={styles.primary} disabled={running} onClick={() => void choose()}>
            Choose file
          </button>
        </div>
      </div>
      <p className={styles.description}>
        Records use the shared column layout described in the documentation and are cross-referenced with the rest of
        the archive. Aviation Safety Network data is only available under licence and is never scraped.
      </p>
      <AnimatePresence initial={false}>
        {status && <StatusLine key={status.id} status={status} onCancel={cancel} />}
      </AnimatePresence>
    </li>
  );
}

function DeveloperTools() {
  const { status, running, start, cancel } = useImport('synthetic');
  const [purging, setPurging] = useState(false);
  return (
    <Disclosure summary="Testing tools">
      <div className={styles.devtools}>
        <p>
          Synthetic records exercise rendering at archive scale. They are clearly titled and can be removed at any time.
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            disabled={running}
            onClick={() => void start({ kind: 'synthetic' })}
          >
            Generate 30,000 synthetic records
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={purging || running}
            onClick={() => {
              if (!desktop) return;
              setPurging(true);
              void desktop.purgeSource('synthetic').finally(() => setPurging(false));
            }}
          >
            {purging ? 'Removing…' : 'Remove synthetic records'}
          </button>
        </div>
        <AnimatePresence initial={false}>
          {status && <StatusLine key={status.id} status={status} onCancel={cancel} />}
        </AnimatePresence>
      </div>
    </Disclosure>
  );
}

function formatWhen(iso: string | null): string {
  if (!iso) return 'never';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? 'unknown'
    : date.toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
}

function ArchiveSettingsRow() {
  const [settings, setSettings] = useState<ArchiveSettings | null>(null);
  const sync = useImportStore((state) => state.byKey[AUTO_SYNC_ID]);
  const running = sync?.state === 'running';

  useEffect(() => {
    void desktop?.getSettings().then(setSettings);
  }, [sync?.state]);

  if (!settings) return null;
  return (
    <section className={styles.settings}>
      <div className={styles.settingsText}>
        <span className={styles.sourceTitle}>Automatic updates</span>
        <span className={styles.publisher}>
          {running
            ? sync.stage
            : `Last updated ${formatWhen(settings.lastSyncAt)}${
                settings.snapshotBuiltAt ? ` · bundled data from ${formatWhen(settings.snapshotBuiltAt)}` : ''
              }`}
        </span>
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} disabled={running} onClick={() => void desktop?.syncNow()}>
          {running ? 'Updating…' : 'Update now'}
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={settings.autoUpdate}
          aria-label="Update the archive automatically every week"
          className={styles.switch}
          onClick={() => void desktop?.setSettings({ autoUpdate: !settings.autoUpdate }).then(setSettings)}
        >
          <motion.span className={styles.knob} layout transition={springs.snappy} />
        </button>
      </div>
    </section>
  );
}

export function DataSourcesSheet({ onClose }: { onClose: () => void }) {
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => previous?.focus();
  }, []);

  return (
    <motion.div
      className={styles.backdrop}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: dismiss }}
      onClick={onClose}
    >
      <motion.section
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-sources-title"
        className={clsx(styles.sheet, 'glass')}
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98, transition: dismiss }}
        transition={springs.panel}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Desktop archive</p>
            <h2 id="data-sources-title" className={styles.title}>
              Data sources
            </h2>
            <p className={styles.lede}>
              Your archive is stored on this computer. Imports run in the background, can be cancelled, and are
              cross-referenced so the same occurrence from two sources becomes one event.
            </p>
          </div>
          <IconButton ref={closeButton} icon="close" label="Close" onClick={onClose} />
        </header>
        <div className={clsx(styles.content, 'scroll-area')}>
          <ArchiveSettingsRow />
          <ul className={styles.sources}>
            {SOURCES.map((source) => (
              <SourceRow key={source.key} source={source} />
            ))}
            <CsvRow />
          </ul>
          <div className={styles.footer}>
            <DeveloperTools />
          </div>
        </div>
      </motion.section>
    </motion.div>
  );
}
