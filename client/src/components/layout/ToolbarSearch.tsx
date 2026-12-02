import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useExplorerStore } from '../../state/explorerStore';
import { Icon } from '../ui/Icon';
import { springs } from '../ui/motion';
import styles from './TopBar.module.css';

const COLLAPSED = 34;
const EXPANDED = 280;

/** Search field that lives in the toolbar while the sidebar is hidden and expands on demand. */
export function ToolbarSearch({ visible }: { visible: boolean }) {
  const { query, revealed, setQuery, setRevealed } = useExplorerStore(
    useShallow((state) => ({
      query: state.query,
      revealed: state.searchRevealed,
      setQuery: state.setQuery,
      setRevealed: state.setSearchRevealed,
    })),
  );
  const input = useRef<HTMLInputElement>(null);
  const expanded = revealed || query.length > 0;

  useEffect(() => {
    if (visible && revealed) input.current?.focus();
  }, [visible, revealed]);

  return (
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          key="toolbar-search"
          className={styles.search}
          data-expanded={expanded || undefined}
          initial={{ opacity: 0, scale: 0.85, width: COLLAPSED }}
          animate={{ opacity: 1, scale: 1, width: expanded ? EXPANDED : COLLAPSED }}
          exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.15 } }}
          transition={springs.snappy}
        >
          <button
            type="button"
            className={styles.searchButton}
            aria-label="Search the archive"
            onClick={() => {
              setRevealed(true);
              input.current?.focus();
            }}
          >
            <Icon name="search" size={15} />
          </button>
          <input
            ref={input}
            type="search"
            value={query}
            tabIndex={expanded ? 0 : -1}
            placeholder="Search events, aircraft, places"
            aria-label="Search the archive"
            onChange={(event) => setQuery(event.target.value)}
            onBlur={() => {
              if (!query) setRevealed(false);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              if (query) setQuery('');
              else {
                setRevealed(false);
                event.currentTarget.blur();
              }
            }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
