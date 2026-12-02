import { useShallow } from 'zustand/react/shallow';
import { COMPACT_LAYOUT_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { desktop, isDesktop } from '../../services/desktop';
import { useExplorerStore, type View } from '../../state/explorerStore';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';
import { SegmentedControl } from '../ui/SegmentedControl';
import { SyncIndicator } from './SyncIndicator';
import { ToolbarSearch } from './ToolbarSearch';
import { Wordmark } from './Wordmark';
import styles from './TopBar.module.css';

const VIEWS = [
  { value: 'explore', label: 'Explore' },
  { value: 'about', label: 'About the archive' },
] as const satisfies ReadonlyArray<{ value: View; label: string }>;

const COMPACT_VIEWS = [
  { value: 'explore', label: 'Explore' },
  { value: 'about', label: 'About' },
] as const satisfies ReadonlyArray<{ value: View; label: string }>;

export interface TopBarProps {
  yearMin: number;
  yearMax: number;
}

export function TopBar({ yearMin, yearMax }: TopBarProps) {
  const { view, setView, sidebarOpen, setSidebarOpen, setImportOpen } = useExplorerStore(
    useShallow((state) => ({
      view: state.view,
      setView: state.setView,
      sidebarOpen: state.sidebarOpen,
      setSidebarOpen: state.setSidebarOpen,
      setImportOpen: state.setImportOpen,
    })),
  );
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);

  return (
    <header className={styles.bar} data-desktop={isDesktop || undefined} data-platform={desktop?.platform}>
      <div className={styles.leading}>
        {!compact && (
          <IconButton
            icon="sidebar"
            label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            aria-pressed={sidebarOpen}
            className={styles.noDrag}
            onClick={() => setSidebarOpen(!sidebarOpen)}
          />
        )}
        <a className={`${styles.brand} ${styles.noDrag}`} href="/" aria-label="MAYDAY home">
          <span className={styles.mark}>
            <Icon name="plane" size={17} />
          </span>
          <Wordmark height={20} className={styles.wordmark} />
        </a>
      </div>

      <SegmentedControl
        className={`${styles.views} ${styles.noDrag}`}
        label="View"
        options={compact ? COMPACT_VIEWS : VIEWS}
        value={view}
        onChange={setView}
      />

      <div className={styles.trailing}>
        <div className={styles.noDrag}>
          <ToolbarSearch visible={!compact && !sidebarOpen} />
        </div>
        {isDesktop && (
          <div className={styles.noDrag}>
            <SyncIndicator />
          </div>
        )}
        {isDesktop && (
          <IconButton
            icon="database"
            label="Data sources"
            className={styles.noDrag}
            onClick={() => setImportOpen(true)}
          />
        )}
        <div className={styles.span} aria-label={`Archive covers ${yearMin} to ${yearMax}`}>
          <span className="tabular">{yearMin}</span>
          <span className={styles.dash} />
          <span className="tabular">{yearMax}</span>
        </div>
      </div>
    </header>
  );
}
