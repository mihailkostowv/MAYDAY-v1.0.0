import type { Ref } from 'react';
import { Icon } from '../ui/Icon';
import styles from './SearchField.module.css';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  busy?: boolean;
  ref?: Ref<HTMLInputElement>;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function SearchField({ value, onChange, busy = false, ref }: SearchFieldProps) {
  return (
    <label className={styles.field} data-busy={busy || undefined}>
      <Icon name="search" size={15} className={styles.icon} />
      <span className="visually-hidden">Search the archive</span>
      <input
        ref={ref}
        type="search"
        value={value}
        placeholder="Search events, aircraft, places"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            if (value) {
              event.stopPropagation();
              onChange('');
            } else {
              event.currentTarget.blur();
            }
          }
        }}
      />
      {value ? (
        <button type="button" className={styles.clear} aria-label="Clear search" onClick={() => onChange('')}>
          <Icon name="close" size={11} strokeWidth={2.2} />
        </button>
      ) : (
        <kbd className={styles.hint} aria-hidden="true">
          {isMac ? '⌘' : 'Ctrl'} K
        </kbd>
      )}
    </label>
  );
}
