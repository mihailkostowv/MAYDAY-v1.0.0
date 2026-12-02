export type ImportSourceKind =
  'wikidata' | 'ntsb' | 'ntsb-pre2008' | 'opensky-aircraft' | 'airports' | 'csv' | 'synthetic' | 'sync';

export interface ArchiveSettings {
  autoUpdate: boolean;
  lastSyncAt: string | null;
  snapshotBuiltAt: string | null;
}

export const AUTO_SYNC_ID = 'auto-sync';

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

export interface DesktopBridge {
  platform: string;
  version: string;
  startImport(request: ImportRequest): Promise<string>;
  cancelImport(id: string): Promise<void>;
  listImports(): Promise<ImportStatus[]>;
  getSettings(): Promise<ArchiveSettings>;
  setSettings(settings: { autoUpdate?: boolean }): Promise<ArchiveSettings>;
  syncNow(): Promise<void>;
  chooseFile(filters: Array<{ name: string; extensions: string[] }>): Promise<string | null>;
  onImportStatus(listener: (status: ImportStatus) => void): () => void;
  purgeSource(source: string): Promise<void>;
  openExternal(url: string): Promise<void>;
}

declare global {
  interface Window {
    maydayDesktop?: DesktopBridge;
  }
}

export const desktop: DesktopBridge | null = typeof window !== 'undefined' ? (window.maydayDesktop ?? null) : null;
export const isDesktop = desktop !== null;
