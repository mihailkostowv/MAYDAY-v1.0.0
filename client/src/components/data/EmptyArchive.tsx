import clsx from 'clsx';
import { motion } from 'motion/react';
import { formatInteger } from '../../lib/format';
import { AUTO_SYNC_ID, isDesktop } from '../../services/desktop';
import { useExplorerStore } from '../../state/explorerStore';
import { useImportStore } from '../../state/importStore';
import { Icon } from '../ui/Icon';
import { springs } from '../ui/motion';
import styles from './EmptyArchive.module.css';

/** Shown when the archive holds no events yet, with the fastest route to real data. */
export function EmptyArchive() {
  const setImportOpen = useExplorerStore((state) => state.setImportOpen);
  const sync = useImportStore((state) => state.byKey[AUTO_SYNC_ID]);
  const building = sync?.state === 'running';
  return (
    <motion.div
      className={clsx(styles.card, 'glass')}
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8 }}
      transition={springs.gentle}
      role="status"
    >
      <span className={styles.icon}>
        <Icon name="database" size={22} />
      </span>
      <h2 className={styles.title}>{building ? 'Building your archive' : 'The archive is empty'}</h2>
      {building ? (
        <>
          <p className={styles.body}>
            Downloading free public datasets and cross-referencing them. Events appear on the globe as each source
            finishes.
          </p>
          <p className={styles.progress}>
            {sync.stage}
            {sync.processed > 0 ? ` · ${formatInteger(sync.processed)} records` : ''}
          </p>
        </>
      ) : isDesktop ? (
        <>
          <p className={styles.body}>
            The archive builds itself from free public datasets shortly after launch. You can also start it now or
            choose individual sources.
          </p>
          <button type="button" className={styles.button} onClick={() => setImportOpen(true)}>
            Import data
          </button>
        </>
      ) : (
        <p className={styles.body}>
          Start the server with <code>AUTO_SYNC=weekly</code> to build it automatically, or run{' '}
          <code>npm run data:sync</code>, then reload this page.
        </p>
      )}
    </motion.div>
  );
}
