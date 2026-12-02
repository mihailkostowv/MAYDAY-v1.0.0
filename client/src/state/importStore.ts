import { create } from 'zustand';
import type { ImportSourceKind, ImportStatus } from '../services/desktop';

interface ImportState {
  byKey: Record<string, ImportStatus>;
  keyById: Record<string, string>;
  track: (key: string, id: string, kind: ImportSourceKind) => void;
  update: (status: ImportStatus) => void;
}

export const useImportStore = create<ImportState>((set) => ({
  byKey: {},
  keyById: {},
  track: (key, id, kind) =>
    set((state) => ({
      keyById: { ...state.keyById, [id]: key },
      byKey: {
        ...state.byKey,
        [key]: { id, kind, state: 'running', stage: 'Starting', processed: 0, message: null },
      },
    })),
  update: (status) =>
    set((state) => {
      const key = state.keyById[status.id] ?? status.kind;
      return { byKey: { ...state.byKey, [key]: status } };
    }),
}));
