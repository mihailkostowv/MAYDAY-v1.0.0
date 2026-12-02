import { EVENT_KINDS, isEventKind, isOutcome } from '@mayday/shared';
import { useEffect } from 'react';
import { DEFAULT_YEARS, useExplorerStore, type ExplorerState } from '../state/explorerStore';

function readInitialState(): Partial<ExplorerState> {
  const params = new URLSearchParams(window.location.search);
  const state: Partial<ExplorerState> = {};
  const event = Number(params.get('event'));
  if (Number.isInteger(event) && event > 0) state.selectedId = event;
  const q = params.get('q');
  if (q) state.query = q.slice(0, 120);
  const kinds = params.get('kinds')?.split(',').filter(isEventKind);
  if (kinds && kinds.length > 0 && kinds.length < EVENT_KINDS.length) state.kinds = kinds;
  const outcome = params.get('outcome');
  if (isOutcome(outcome)) state.outcome = outcome;
  const from = Number(params.get('from'));
  const to = Number(params.get('to'));
  if (from || to) {
    const start = Number.isInteger(from) && from >= DEFAULT_YEARS[0] ? from : DEFAULT_YEARS[0];
    const end = Number.isInteger(to) && to <= DEFAULT_YEARS[1] && to >= start ? to : DEFAULT_YEARS[1];
    state.years = [start, end];
  }
  if (window.location.hash === '#about') state.view = 'about';
  return state;
}

function writeUrl(state: ExplorerState): void {
  const params = new URLSearchParams();
  if (state.selectedId !== null) params.set('event', String(state.selectedId));
  if (state.query.trim()) params.set('q', state.query.trim());
  if (state.kinds.length > 0) params.set('kinds', state.kinds.join(','));
  if (state.outcome) params.set('outcome', state.outcome);
  if (state.years[0] !== DEFAULT_YEARS[0]) params.set('from', String(state.years[0]));
  if (state.years[1] !== DEFAULT_YEARS[1]) params.set('to', String(state.years[1]));
  const search = params.toString();
  const url = `${window.location.pathname}${search ? `?${search}` : ''}${state.view === 'about' ? '#about' : ''}`;
  if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(null, '', url);
  }
}

/** Applies selection and filters from the address bar. Call once before the first render. */
export function hydrateExplorerStateFromUrl(): void {
  const initial = readInitialState();
  if (Object.keys(initial).length > 0) useExplorerStore.setState(initial);
}

/** Mirrors selection and filters into the address bar so every view can be shared. */
export function useUrlState(): void {
  useEffect(() => {
    let timer = 0;
    const unsubscribe = useExplorerStore.subscribe((state) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => writeUrl(state), 250);
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);
}
