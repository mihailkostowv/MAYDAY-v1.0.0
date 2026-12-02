import { OUTCOME_LABELS, OUTCOMES, type ArchiveStats, type EventFilters, type Outcome } from '@mayday/shared';
import { useCallback, useMemo, useRef, type Ref } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEventList } from '../../hooks/useArchive';
import { formatInteger } from '../../lib/format';
import { DEFAULT_YEARS, hasActiveFilters, useExplorerStore } from '../../state/explorerStore';
import { SegmentedControl } from '../ui/SegmentedControl';
import { KindFilter } from './KindFilter';
import { ResultsList } from './ResultsList';
import { SearchField } from './SearchField';
import styles from './Sidebar.module.css';
import { SidebarFrame } from './SidebarFrame';
import { YearRange } from './YearRange';
import { LAYOUT } from '../../styles/layout';

type OutcomeOption = Outcome | 'all';

const OUTCOME_OPTIONS: ReadonlyArray<{ value: OutcomeOption; label: string }> = [
  { value: 'all', label: 'All' },
  ...OUTCOMES.map((outcome) => ({ value: outcome, label: OUTCOME_LABELS[outcome] })),
];

export interface SidebarProps {
  stats: ArchiveStats | undefined;
  apiFilters: EventFilters;
  histogram: Map<number, number> | null;
  mappedMatches: number | null;
  searchBusy: boolean;
  searchRef: Ref<HTMLInputElement>;
  compact: boolean;
  viewportHeight: number;
  onSheetSnap?: (fraction: number) => void;
  className?: string;
}

export function shortSourceName(code: string): string {
  return code.length <= 4 ? code.toUpperCase() : code.charAt(0).toUpperCase() + code.slice(1);
}

function SourceSummary({ stats }: { stats: ArchiveStats }) {
  const parts = stats.sources
    .slice(0, 4)
    .map((source) => `${shortSourceName(source.code)} ${formatInteger(source.count)}`);
  return (
    <p className={styles.sources}>
      {parts.join(' · ')}
      {parts.length > 0 ? '. ' : ''}
      Coverage is incomplete and positions may be approximate. Records from different sources are merged when they
      describe the same occurrence.
    </p>
  );
}

export function Sidebar({
  stats,
  apiFilters,
  histogram,
  mappedMatches,
  searchBusy,
  searchRef,
  compact,
  viewportHeight,
  onSheetSnap,
  className,
}: SidebarProps) {
  const sidebarOpen = useExplorerStore((state) => state.sidebarOpen);
  const { query, kinds, outcome, years, selectedId } = useExplorerStore(
    useShallow((state) => ({
      query: state.query,
      kinds: state.kinds,
      outcome: state.outcome,
      years: state.years,
      selectedId: state.selectedId,
    })),
  );
  const actions = useExplorerStore(
    useShallow((state) => ({
      setQuery: state.setQuery,
      toggleKind: state.toggleKind,
      setKinds: state.setKinds,
      setOutcome: state.setOutcome,
      setYears: state.setYears,
      select: state.select,
      resetFilters: state.resetFilters,
    })),
  );

  const list = useEventList(apiFilters);
  const items = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  const total = list.data?.pages[0]?.total ?? null;
  const filtersActive = hasActiveFilters({ query, kinds, outcome, years });
  const listRef = useRef(list);
  listRef.current = list;

  const loadMore = useCallback(() => {
    const current = listRef.current;
    if (current.hasNextPage && !current.isFetchingNextPage) void current.fetchNextPage();
  }, []);

  const select = useCallback((id: number) => actions.select(id), [actions]);

  return (
    <SidebarFrame
      compact={compact}
      open={sidebarOpen}
      offset={LAYOUT.sidebarWidth + LAYOUT.inset * 2}
      viewportHeight={viewportHeight}
      onSnapChange={onSheetSnap}
      className={className}
    >
      <div className={styles.header}>
        <h1 className={styles.headline}>
          Every record.
          <br />A place in history.
        </h1>
        <p className={styles.lede}>
          Documented aviation accidents, attacks and combat losses, from the Second World War to today.
        </p>

        <dl className={styles.stats}>
          <div className={styles.stat}>
            <dt>In the archive</dt>
            <dd className="tabular">{stats ? formatInteger(stats.total) : '—'}</dd>
          </div>
          <div className={styles.stat}>
            <dt>Mapped</dt>
            <dd className="tabular">{stats ? formatInteger(stats.mapped) : '—'}</dd>
          </div>
          <div className={styles.stat}>
            <dt>Sources</dt>
            <dd className="tabular">{stats ? stats.sources.length : '—'}</dd>
          </div>
        </dl>
        {stats && <SourceSummary stats={stats} />}
      </div>

      <div className={styles.filters}>
        <SearchField ref={searchRef} value={query} onChange={actions.setQuery} busy={searchBusy} />

        <section className={styles.section}>
          <h2 className={styles.label}>Event type</h2>
          <KindFilter value={kinds} onToggle={actions.toggleKind} onClear={() => actions.setKinds([])} />
        </section>

        <section className={styles.section}>
          <h2 className={styles.label}>Outcome</h2>
          <SegmentedControl
            label="Outcome"
            size="sm"
            options={OUTCOME_OPTIONS}
            value={outcome ?? 'all'}
            onChange={(value) => actions.setOutcome(value === 'all' ? null : value)}
          />
        </section>

        <section className={styles.section}>
          <h2 className={styles.label}>Time span</h2>
          <YearRange
            min={DEFAULT_YEARS[0]}
            max={DEFAULT_YEARS[1]}
            value={years}
            onChange={actions.setYears}
            histogram={histogram}
          />
        </section>
      </div>

      <div className={styles.resultsHeader}>
        <span className={styles.count} aria-live="polite">
          {total === null ? 'Loading records…' : `${formatInteger(total)} ${total === 1 ? 'record' : 'records'}`}
          {mappedMatches !== null && total !== null && (
            <span className={styles.countMapped}> · {formatInteger(mappedMatches)} on map</span>
          )}
        </span>
        {filtersActive && (
          <button type="button" className={styles.reset} onClick={actions.resetFilters} aria-label="Reset filters">
            Reset
          </button>
        )}
      </div>

      {list.isError ? (
        <div className={styles.error} role="alert">
          <p>The archive could not be reached.</p>
          <button type="button" onClick={() => void list.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <ResultsList
          items={items}
          selectedId={selectedId}
          hasMore={Boolean(list.hasNextPage)}
          isLoading={list.isPending}
          isFetchingMore={list.isFetchingNextPage}
          onLoadMore={loadMore}
          onSelect={select}
        />
      )}
    </SidebarFrame>
  );
}
