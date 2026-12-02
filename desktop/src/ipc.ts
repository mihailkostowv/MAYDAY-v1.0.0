export type ImportSourceKind =
  'wikidata' | 'ntsb' | 'ntsb-pre2008' | 'opensky-aircraft' | 'airports' | 'csv' | 'synthetic' | 'sync';

export interface ImportRequest {
  kind: ImportSourceKind;
  source?: string;
  file?: string;
}

export interface ImportStatus {
  id: string;
  kind: ImportSourceKind;
  state: 'running' | 'succeeded' | 'failed' | 'cancelled';
  stage: string;
  processed: number;
  message: string | null;
}

export interface ArchiveSettings {
  autoUpdate: boolean;
  lastSyncAt: string | null;
  snapshotBuiltAt: string | null;
}

export type BackendRequest =
  | { type: 'import:start'; id: string; request: ImportRequest }
  | { type: 'import:cancel'; id: string }
  | { type: 'import:list'; id: string }
  | { type: 'source:purge'; id: string; source: string }
  | { type: 'settings:get'; id: string }
  | { type: 'settings:set'; id: string; settings: Partial<Pick<ArchiveSettings, 'autoUpdate'>> }
  | { type: 'sync:now'; id: string }
  | { type: 'shutdown' };

export type BackendMessage =
  | { type: 'ready'; port: number }
  | { type: 'fatal'; message: string }
  | { type: 'import:status'; status: ImportStatus }
  | { type: 'reply'; id: string; error: string | null; value?: unknown };

export const CSV_SOURCES = ['custom', 'asn', 'aaib', 'bea', 'tsb', 'atsb'] as const;
export const AUTO_SYNC_ID = 'auto-sync';
