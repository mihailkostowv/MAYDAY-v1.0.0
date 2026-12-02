import { ARCHIVE_START_YEAR } from '@mayday/shared';
import { AnimatePresence } from 'motion/react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import styles from './App.module.css';
import { AboutSheet } from './components/about/AboutSheet';
import { DataSourcesSheet } from './components/data/DataSourcesSheet';
import { EmptyArchive } from './components/data/EmptyArchive';
import { EventDetailPanel } from './components/detail/EventDetailPanel';
import { GlobeBoundary, GlobeUnavailable, supportsWebGL2 } from './components/globe/GlobeBoundary';
import { GlobeView, type ViewPadding } from './components/globe/GlobeView';
import { MapControls } from './components/globe/MapControls';
import { MapLegend } from './components/globe/MapLegend';
import { PerfHud } from './components/globe/PerfHud';
import { TopBar } from './components/layout/TopBar';
import { Sidebar } from './components/sidebar/Sidebar';
import type { GlobeEngine } from './globe/GlobeEngine';
import { useEventDetail, useFilteredPoints, usePointsIndex, useSearchMatches, useStats } from './hooks/useArchive';
import { useDesktopImports } from './hooks/useDesktopImports';
import { useExplorerFilters } from './hooks/useExplorerFilters';
import { useHotkeys } from './hooks/useHotkeys';
import { COMPACT_LAYOUT_QUERY, useMediaQuery, useViewportHeight } from './hooks/useMediaQuery';
import { useUrlState } from './hooks/useUrlState';
import { pointById } from './lib/pointsIndex';
import { CURRENT_YEAR, useExplorerStore } from './state/explorerStore';
import { LAYOUT, layoutVariables } from './styles/layout';

export function App() {
  useUrlState();
  useDesktopImports();

  const stats = useStats();
  const points = usePointsIndex();
  const { apiFilters, pointFilter, debouncedQuery, isSettling } = useExplorerFilters();
  const matches = useSearchMatches(debouncedQuery);
  const awaitingMatches = debouncedQuery !== '' && matches.ids === null;
  const filtered = useFilteredPoints(points.data, pointFilter, matches.ids, awaitingMatches);
  const heldMatches = useRef(matches.ids);
  if (!awaitingMatches) heldMatches.current = matches.ids;
  const gpuMatches = awaitingMatches ? heldMatches.current : matches.ids;

  const {
    selectedId,
    selectionNonce,
    view,
    sidebarOpen,
    importOpen,
    select,
    setView,
    setSearchRevealed,
    setImportOpen,
  } = useExplorerStore(
    useShallow((state) => ({
      importOpen: state.importOpen,
      setImportOpen: state.setImportOpen,
      selectedId: state.selectedId,
      selectionNonce: state.selectionNonce,
      view: state.view,
      sidebarOpen: state.sidebarOpen,
      select: state.select,
      setView: state.setView,
      setSearchRevealed: state.setSearchRevealed,
    })),
  );

  const selected = useMemo(
    () => (points.data && selectedId !== null ? pointById(points.data, selectedId) : null),
    [points.data, selectedId],
  );
  const detail = useEventDetail(selectedId);
  const route = detail.data && detail.data.id === selectedId ? detail.data.route : null;

  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const [webgl] = useState(supportsWebGL2);
  const viewportHeight = useViewportHeight();
  const detailOpen = selectedId !== null;
  const [sheetFraction, setSheetFraction] = useState(0.52);

  const padding = useMemo<ViewPadding>(() => {
    const top = LAYOUT.topbarHeight;
    if (compact) {
      const ratio = detailOpen ? LAYOUT.compactDetailRatio : sheetFraction;
      return { top, right: 0, left: 0, bottom: Math.round(viewportHeight * ratio) };
    }
    return {
      top,
      left: sidebarOpen ? LAYOUT.sidebarWidth + LAYOUT.inset * 2 : 0,
      right: detailOpen ? LAYOUT.detailWidth + LAYOUT.inset * 2 : 0,
      bottom: 0,
    };
  }, [compact, detailOpen, viewportHeight, sidebarOpen, sheetFraction]);

  const engine = useRef<GlobeEngine | null>(null);
  const onEngine = useCallback((instance: GlobeEngine | null) => {
    engine.current = instance;
  }, []);

  const [perfVisible, setPerfVisible] = useState(() => new URLSearchParams(window.location.search).has('perf'));
  const [interacted, setInteracted] = useState(false);
  const onInteraction = useCallback(() => setInteracted(true), []);
  const searchInput = useRef<HTMLInputElement>(null);

  useHotkeys([
    {
      key: 'p',
      shift: true,
      handler: () => setPerfVisible((value) => !value),
    },
    {
      key: 'k',
      meta: true,
      handler: (event) => {
        event.preventDefault();
        setView('explore');
        if (!compact && !sidebarOpen) {
          setSearchRevealed(true);
          return;
        }
        searchInput.current?.focus();
        searchInput.current?.select();
      },
    },
    {
      key: '/',
      handler: (event) => {
        event.preventDefault();
        if (!compact && !sidebarOpen) setSearchRevealed(true);
        else searchInput.current?.focus();
      },
    },
    {
      key: 'Escape',
      allowInInputs: true,
      handler: () => {
        if (importOpen) setImportOpen(false);
        else if (view === 'about') setView('explore');
        else if (selectedId !== null) select(null);
      },
    },
  ]);

  const searchBusy = isSettling || matches.isFetching;
  const archiveUnavailable = points.isError || stats.isError;

  return (
    <div className={styles.app} style={layoutVariables}>
      {webgl ? (
        <GlobeBoundary>
          <GlobeView
            index={points.data}
            positions={filtered?.positions ?? null}
            filter={pointFilter}
            allowedIds={gpuMatches}
            selected={selected}
            selectionNonce={selectionNonce}
            route={route}
            padding={padding}
            onSelect={select}
            onInteraction={onInteraction}
            onEngine={onEngine}
          />
        </GlobeBoundary>
      ) : (
        <GlobeUnavailable reason="This device does not support WebGL 2, which the 3D globe requires." />
      )}

      <TopBar yearMin={stats.data?.yearMin ?? ARCHIVE_START_YEAR} yearMax={stats.data?.yearMax ?? CURRENT_YEAR} />

      <Sidebar
        className={compact && detailOpen ? styles.hiddenOnCompact : undefined}
        stats={stats.data}
        apiFilters={apiFilters}
        histogram={filtered?.histogram ?? null}
        mappedMatches={filtered ? filtered.positions.length : null}
        searchBusy={searchBusy}
        searchRef={searchInput}
        compact={compact}
        viewportHeight={viewportHeight}
        onSheetSnap={setSheetFraction}
      />

      <MapControls
        offsetRight={detailOpen && !compact ? LAYOUT.detailWidth + LAYOUT.inset : 0}
        onReset={() => engine.current?.resetView()}
        onZoomIn={() => engine.current?.zoomBy(1)}
        onZoomOut={() => engine.current?.zoomBy(-1)}
      />

      <MapLegend
        mapped={filtered ? filtered.positions.length : null}
        showHint={!interacted && !detailOpen}
        offsetLeft={sidebarOpen ? 0 : -(LAYOUT.sidebarWidth + LAYOUT.inset)}
      />

      <AnimatePresence>
        {selectedId !== null && (
          <EventDetailPanel
            key="detail"
            eventId={selectedId}
            point={selected}
            onClose={() => select(null)}
            onFitRoute={() => engine.current?.fitRoute()}
            onLocate={() => selected && engine.current?.flyTo(selected.lon, selected.lat)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {stats.data && stats.data.total === 0 && !importOpen && <EmptyArchive key="empty" />}
      </AnimatePresence>

      <AnimatePresence>
        {view === 'about' && <AboutSheet stats={stats.data} onClose={() => setView('explore')} />}
      </AnimatePresence>

      <AnimatePresence>
        {importOpen && <DataSourcesSheet key="data-sources" onClose={() => setImportOpen(false)} />}
      </AnimatePresence>

      {perfVisible && <PerfHud />}

      {archiveUnavailable && (
        <div className={styles.banner} role="alert">
          The archive service is unavailable. Check that the API is running, then reload the page.
        </div>
      )}
    </div>
  );
}
