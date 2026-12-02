import type { EventRoute } from '@mayday/shared';
import { Disclosure } from '../ui/Disclosure';
import { Icon } from '../ui/Icon';
import styles from './EventDetailPanel.module.css';

export interface RouteCardProps {
  route: EventRoute;
  onFit: () => void;
}

function placeLabel(name: string, code: string | null): string {
  return code && !name.includes(code) ? `${name} (${code})` : name;
}

export function RouteCard({ route, onFit }: RouteCardProps) {
  return (
    <section className={styles.route}>
      <div className={styles.routeHeader}>
        <span className={styles.routeTitle}>
          <Icon name="route" size={15} />
          Flight route
        </span>
        <span className={styles.routeBadge}>{route.basis === 'approximate' ? 'Approximate' : 'Recorded'}</span>
      </div>

      <ol className={styles.routeStops}>
        <li>
          <span className={styles.stopDot} data-role="origin" />
          <span>
            <span className={styles.stopLabel}>Departed</span>
            {placeLabel(route.origin.name, route.origin.code)}
          </span>
        </li>
        <li>
          <span className={styles.stopDot} data-role="event" />
          <span>
            <span className={styles.stopLabel}>Occurrence</span>
            Event location
          </span>
        </li>
        {route.destination && (
          <li>
            <span className={styles.stopDot} data-role="destination" />
            <span>
              <span className={styles.stopLabel}>Planned destination</span>
              {placeLabel(route.destination.name, route.destination.code)}
            </span>
          </li>
        )}
      </ol>

      <div className={styles.routeActions}>
        <button type="button" className={styles.routeButton} onClick={onFit}>
          Fit route to view
        </button>
        {route.sourceUrl && (
          <a className={styles.routeLink} href={route.sourceUrl} target="_blank" rel="noopener noreferrer">
            Route source <Icon name="external" size={12} />
          </a>
        )}
      </div>

      <div className={styles.routeDetails}>
        <Disclosure summary="Sources and limitations">
          The line is a great-circle connection between the departure airport and the recorded event position. The
          actual flight track is not available and may differ substantially.
        </Disclosure>
      </div>
    </section>
  );
}
