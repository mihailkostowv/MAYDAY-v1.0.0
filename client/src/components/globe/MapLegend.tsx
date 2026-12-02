import { AnimatePresence, motion } from 'motion/react';
import { formatInteger } from '../../lib/format';
import { Icon } from '../ui/Icon';
import { springs } from '../ui/motion';
import styles from './MapLegend.module.css';

export interface MapLegendProps {
  mapped: number | null;
  showHint: boolean;
  offsetLeft: number;
}

export function MapLegend({ mapped, showHint, offsetLeft }: MapLegendProps) {
  return (
    <motion.div className={styles.legend} initial={false} animate={{ x: offsetLeft }} transition={springs.panel}>
      <div className={styles.card}>
        <span className={styles.item}>
          <Icon name="plane" size={13} className={styles.fatal} />
          Fatal
        </span>
        <span className={styles.item}>
          <Icon name="plane" size={13} className={styles.nonFatal} />
          Non-fatal
        </span>
        <span className={styles.item}>
          <Icon name="plane" size={13} className={styles.unknown} />
          Unknown
        </span>
        <span className={styles.item}>
          <span className={styles.cluster} />
          One event per point
        </span>
        <span className={styles.item}>
          <Icon name="plane" size={13} className={styles.selected} />
          Selected
        </span>
        {mapped !== null && (
          <span className={styles.count}>
            <span className="tabular">{formatInteger(mapped)}</span> on map
          </span>
        )}
      </div>
      <AnimatePresence>
        {showHint && (
          <motion.div
            className={styles.hint}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.25 }}
          >
            Drag to rotate · Scroll to zoom · Click a plane for details
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
