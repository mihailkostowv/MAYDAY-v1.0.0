import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { ArchiveSettings, ImportRequest, ImportStatus } from './ipc';

const versionArgument = process.argv.find((argument) => argument.startsWith('--mayday-version='));

contextBridge.exposeInMainWorld('maydayDesktop', {
  platform: process.platform,
  version: versionArgument ? versionArgument.split('=')[1] : '0.0.0',
  startImport: (request: ImportRequest) => ipcRenderer.invoke('import:start', request) as Promise<string>,
  cancelImport: (id: string) => ipcRenderer.invoke('import:cancel', id) as Promise<void>,
  listImports: () => ipcRenderer.invoke('import:list') as Promise<ImportStatus[]>,
  getSettings: () => ipcRenderer.invoke('settings:get') as Promise<ArchiveSettings>,
  setSettings: (settings: { autoUpdate?: boolean }) =>
    ipcRenderer.invoke('settings:set', settings) as Promise<ArchiveSettings>,
  syncNow: () => ipcRenderer.invoke('sync:now') as Promise<void>,
  purgeSource: (source: string) => ipcRenderer.invoke('source:purge', source) as Promise<void>,
  chooseFile: (filters: Array<{ name: string; extensions: string[] }>) =>
    ipcRenderer.invoke('dialog:open-file', filters) as Promise<string | null>,
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url) as Promise<void>,
  onImportStatus: (listener: (status: ImportStatus) => void) => {
    const handler = (_event: IpcRendererEvent, status: ImportStatus) => listener(status);
    ipcRenderer.on('import:status', handler);
    return () => {
      ipcRenderer.removeListener('import:status', handler);
    };
  },
});
