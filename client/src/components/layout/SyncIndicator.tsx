import { AnimatePresence, motion } from 'motion/react';
import { formatInteger } from '../../lib/format';
import { AUTO_SYNC_ID } from '../../services/desktop';
import { useExplorerStore } from '../../state/explorerStore';
import { useImportStore } from '../../state/importStore';
import { springs } from '../ui/motion';
import styles from './TopBar.module.css';

/** Toolbar pill that shows background archive syncs and opens the data sources sheet. */
export function SyncIndicator() {
  const status = useImportStore((state) => state.byKey[AUTO_SYNC_ID] ?? state.byKey.sync);
  const setImportOpen = useExplorerStore((state) => state.setImportOpen);
  const running = status?.state === 'running';

  return (
    <AnimatePresence initial={false}>
      {running && status && (
        <motion.button
          key="sync"
          type="button"
          className={styles.sync}
          initial={{ opacity: 0, scale: 0.9, x: 8 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          exit={{ opacity: 0, scale: 0.9, x: 8 }}
          transition={springs.snappy}
          onClick={() => setImportOpen(true)}
          title={status.stage}
        >
          <span className={styles.syncSpinner} aria-hidden="true" />
          <span className={styles.syncText}>
            Updating archive{status.processed > 0 ? ` · ${formatInteger(status.processed)}` : ''}
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
