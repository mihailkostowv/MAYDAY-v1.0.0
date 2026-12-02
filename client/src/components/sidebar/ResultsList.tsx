import type { EventSummary } from '@mayday/shared';
import { useVirtualizer } from '@tanstack/react-virtual';
import clsx from 'clsx';
import { memo, useEffect, useRef } from 'react';
import { formatEventDate, formatInteger, kindLabel } from '../../lib/format';
import styles from './ResultsList.module.css';

const ROW_HEIGHT = 78;
const ROW_GAP = 4;

export interface ResultsListProps {
  items: EventSummary[];
  selectedId: number | null;
  hasMore: boolean;
  isLoading: boolean;
  isFetchingMore: boolean;
  onLoadMore: () => void;
  onSelect: (id: number) => void;
}

const ResultRow = memo(function ResultRow({
  item,
  selected,
  onSelect,
}: {
  item: EventSummary;
  selected: boolean;
  onSelect: (id: number) => void;
}) {
  const meta = [item.countryName, item.aircraftType].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      className={clsx(styles.row, selected && styles.selected)}
      aria-current={selected || undefined}
      onClick={() => onSelect(item.id)}
    >
      <span className={styles.rowTop}>
        <span className="tabular">{formatEventDate(item.occurredOn, item.datePrecision)}</span>
        <span className={styles.dot} />
        <span>{kindLabel(item.kind)}</span>
        {!item.mapped && <span className={styles.unmapped}>No position</span>}
      </span>
      <span className={styles.title}>{item.title}</span>
      <span className={styles.rowBottom}>
        <span className={styles.meta}>{meta || 'Details unavailable'}</span>
        {item.fatalities !== null && item.fatalities > 0 && (
          <span className={styles.fatalities}>
            <span className="tabular">{formatInteger(item.fatalities)}</span> fatal
          </span>
        )}
      </span>
    </button>
  );
});

export function ResultsList({
  items,
  selectedId,
  hasMore,
  isLoading,
  isFetchingMore,
  onLoadMore,
  onSelect,
}: ResultsListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length + (hasMore ? 1 : 0),
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT + ROW_GAP,
    overscan: 8,
  });
  const virtualItems = virtualizer.getVirtualItems();
  const lastIndex = virtualItems.at(-1)?.index ?? 0;

  useEffect(() => {
    if (hasMore && !isFetchingMore && lastIndex >= items.length - 6) onLoadMore();
  }, [hasMore, isFetchingMore, lastIndex, items.length, onLoadMore]);

  const revealedId = useRef<number | null>(null);
  useEffect(() => {
    if (selectedId === null) {
      revealedId.current = null;
      return;
    }
    if (revealedId.current === selectedId) return;
    const index = items.findIndex((item) => item.id === selectedId);
    if (index < 0) return;
    revealedId.current = selectedId;
    virtualizer.scrollToIndex(index, { align: 'auto' });
  }, [selectedId, items, virtualizer]);

  if (isLoading && items.length === 0) {
    return (
      <div className={styles.skeletons} aria-busy="true" aria-label="Loading records">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className={styles.skeleton} style={{ animationDelay: `${index * 80}ms` }} />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>No matching records</p>
        <p className={styles.emptyBody}>Try a broader search or widen the time span.</p>
      </div>
    );
  }

  return (
    <div ref={scroller} className={clsx(styles.scroller, 'scroll-area')} role="list" aria-label="Matching records">
      <div className={styles.canvas} style={{ height: virtualizer.getTotalSize() }}>
        {virtualItems.map((virtualItem) => {
          const item = items[virtualItem.index];
          return (
            <div
              key={item?.id ?? 'loader'}
              role="listitem"
              className={styles.slot}
              style={{ height: ROW_HEIGHT, transform: `translateY(${virtualItem.start}px)` }}
            >
              {item ? (
                <ResultRow item={item} selected={item.id === selectedId} onSelect={onSelect} />
              ) : (
                <div className={styles.loader}>Loading more…</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
