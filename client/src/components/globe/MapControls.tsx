import { IconButton } from '../ui/IconButton';
import styles from './MapControls.module.css';

export interface MapControlsProps {
  onReset: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  offsetRight: number;
}

export function MapControls({ onReset, onZoomIn, onZoomOut, offsetRight }: MapControlsProps) {
  return (
    <div className={styles.controls} style={{ transform: `translate3d(${-offsetRight}px, 0, 0)` }}>
      <IconButton icon="globe" label="Reset to globe view" variant="glass" onClick={onReset} />
      <div className={styles.group}>
        <IconButton icon="plus" label="Zoom in" onClick={onZoomIn} />
        <span className={styles.divider} />
        <IconButton icon="minus" label="Zoom out" onClick={onZoomOut} />
      </div>
    </div>
  );
}
