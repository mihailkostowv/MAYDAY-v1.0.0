import { EVENT_KIND_LABELS, EVENT_KINDS, type EventKind } from '@mayday/shared';
import clsx from 'clsx';
import styles from './Filters.module.css';

export interface KindFilterProps {
  value: EventKind[];
  onToggle: (kind: EventKind) => void;
  onClear: () => void;
}

export function KindFilter({ value, onToggle, onClear }: KindFilterProps) {
  const all = value.length === 0;
  return (
    <div className={styles.chips} role="group" aria-label="Event type">
      <button
        type="button"
        className={clsx(styles.chip, all && styles.chipActive)}
        aria-pressed={all}
        onClick={onClear}
      >
        All
      </button>
      {EVENT_KINDS.map((kind) => {
        const active = value.includes(kind);
        return (
          <button
            key={kind}
            type="button"
            className={clsx(styles.chip, active && styles.chipActive)}
            aria-pressed={active}
            onClick={() => onToggle(kind)}
          >
            {EVENT_KIND_LABELS[kind]}
          </button>
        );
      })}
    </div>
  );
}
