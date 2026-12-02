import { ARCHIVE_START_YEAR, type EventKind, type Outcome } from '@mayday/shared';
import { create } from 'zustand';

export const CURRENT_YEAR = new Date().getUTCFullYear();
export const DEFAULT_YEARS: [number, number] = [ARCHIVE_START_YEAR, CURRENT_YEAR];

export type View = 'explore' | 'about';

export interface ExplorerState {
  query: string;
  kinds: EventKind[];
  outcome: Outcome | null;
  years: [number, number];
  selectedId: number | null;
  selectionNonce: number;
  view: View;
  sidebarOpen: boolean;
  searchRevealed: boolean;
  importOpen: boolean;
  setQuery: (query: string) => void;
  toggleKind: (kind: EventKind) => void;
  setKinds: (kinds: EventKind[]) => void;
  setOutcome: (outcome: Outcome | null) => void;
  setYears: (years: [number, number]) => void;
  select: (id: number | null) => void;
  setView: (view: View) => void;
  setSidebarOpen: (open: boolean) => void;
  setSearchRevealed: (revealed: boolean) => void;
  setImportOpen: (open: boolean) => void;
  resetFilters: () => void;
}

export const useExplorerStore = create<ExplorerState>((set) => ({
  query: '',
  kinds: [],
  outcome: null,
  years: DEFAULT_YEARS,
  selectedId: null,
  selectionNonce: 0,
  view: 'explore',
  sidebarOpen: true,
  searchRevealed: false,
  importOpen: false,
  setQuery: (query) => set({ query }),
  toggleKind: (kind) =>
    set((state) => ({
      kinds: state.kinds.includes(kind) ? state.kinds.filter((item) => item !== kind) : [...state.kinds, kind],
    })),
  setKinds: (kinds) => set({ kinds }),
  setOutcome: (outcome) => set({ outcome }),
  setYears: (years) => set({ years }),
  select: (id) => set((state) => ({ selectedId: id, selectionNonce: state.selectionNonce + 1 })),
  setView: (view) => set({ view }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen, searchRevealed: false }),
  setSearchRevealed: (searchRevealed) => set({ searchRevealed }),
  setImportOpen: (importOpen) => set({ importOpen }),
  resetFilters: () => set({ query: '', kinds: [], outcome: null, years: DEFAULT_YEARS }),
}));

export function hasActiveFilters(state: Pick<ExplorerState, 'query' | 'kinds' | 'outcome' | 'years'>): boolean {
  return (
    state.query.trim() !== '' ||
    state.kinds.length > 0 ||
    state.outcome !== null ||
    state.years[0] !== DEFAULT_YEARS[0] ||
    state.years[1] !== DEFAULT_YEARS[1]
  );
}
