import type { EventDetail } from '@mayday/shared';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { useEventDetail } from '../../hooks/useArchive';
import {
  compassPoint,
  COORDINATE_PRECISION_LABELS,
  formatCoordinates,
  formatEventDate,
  formatFatalities,
  formatInteger,
  kindLabel,
} from '../../lib/format';
import type { IndexedPoint } from '../../lib/pointsIndex';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/IconButton';
import styles from './EventDetailPanel.module.css';
import { RouteCard } from './RouteCard';
import { SourceList } from './SourceList';

export interface EventDetailPanelProps {
  eventId: number;
  point: IndexedPoint | null;
  onClose: () => void;
  onFitRoute: () => void;
  onLocate: () => void;
  className?: string;
}

function Fact({ label, value, hint }: { label: string; value: string | null; hint?: string }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd>
        <span className={clsx(!value && styles.missing)}>{value ?? 'Not stated'}</span>
        {hint && <span className={styles.factHint}>{hint}</span>}
      </dd>
    </div>
  );
}

function headingDescription(detail: EventDetail): { value: string | null; hint?: string } {
  if (!detail.heading) return { value: null };
  const degrees = Math.round(detail.heading.degrees);
  return {
    value: `${degrees}° ${compassPoint(degrees)}`,
    hint: detail.heading.basis === 'reported' ? 'Reported heading' : 'Estimated from route',
  };
}

function DetailBody({ detail, onFitRoute }: { detail: EventDetail; onFitRoute: () => void }) {
  const heading = headingDescription(detail);
  const location = detail.location;
  return (
    <>
      <div className={styles.metrics}>
        <div className={clsx(styles.metric, detail.outcome === 'fatal' && styles.metricFatal)}>
          <span className={styles.metricLabel}>Fatalities</span>
          <span className={clsx(styles.metricValue, 'tabular')}>
            {detail.fatalities === null ? '—' : formatInteger(detail.fatalities)}
          </span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>Aboard</span>
          <span className={clsx(styles.metricValue, 'tabular')}>
            {detail.occupants === null ? '—' : formatInteger(detail.occupants)}
          </span>
        </div>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>Confidence</span>
          <span className={clsx(styles.metricValue, 'tabular')}>{Math.round(detail.confidence * 100)}%</span>
        </div>
      </div>

      {detail.route && location && <RouteCard route={detail.route} onFit={onFitRoute} />}

      <dl className={styles.facts}>
        <Fact label="Country" value={detail.countryName} />
        <Fact label="Location" value={detail.locationName} />
        <Fact label="Aircraft" value={detail.aircraftType} />
        <Fact label="Registration" value={detail.registration} />
        <Fact label="Operator" value={detail.operator} />
        {detail.flightNumber && <Fact label="Flight" value={detail.flightNumber} />}
        <Fact
          label="Position"
          value={location ? formatCoordinates(location.lon, location.lat) : null}
          hint={location ? COORDINATE_PRECISION_LABELS[location.precision] : 'No coordinates in any source'}
        />
        <Fact label="Icon heading" value={heading.value} hint={heading.hint} />
      </dl>

      {detail.heading?.basis === 'route' && (
        <p className={styles.note}>
          The marker points along the approximate route&apos;s arrival direction. It is not a verified aircraft heading
          at the time of the occurrence.
        </p>
      )}

      {detail.summary && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>What happened</h3>
          <p className={styles.summary}>{detail.summary}</p>
        </section>
      )}

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>
          Sources <span className={styles.sectionCount}>{detail.sources.length}</span>
        </h3>
        <SourceList sources={detail.sources} />
      </section>
    </>
  );
}

function DetailSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true" aria-label="Loading record">
      <div className={styles.skeletonMetrics} />
      <div className={styles.skeletonLine} style={{ width: '92%' }} />
      <div className={styles.skeletonLine} style={{ width: '78%' }} />
      <div className={styles.skeletonLine} style={{ width: '85%' }} />
      <div className={styles.skeletonLine} style={{ width: '60%' }} />
    </div>
  );
}

export function EventDetailPanel({ eventId, point, onClose, onFitRoute, onLocate, className }: EventDetailPanelProps) {
  const query = useEventDetail(eventId);
  const detail = query.data?.id === eventId ? query.data : undefined;
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [eventId]);

  const title = detail?.title ?? point?.title ?? 'Loading record';
  const kind = detail?.kind ?? point?.kind;

  return (
    <motion.aside
      className={clsx(styles.panel, 'glass', className)}
      aria-label="Event details"
      initial={{ opacity: 0, x: 28, scale: 0.985 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: 16, scale: 0.99, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }}
      transition={{ type: 'spring', stiffness: 400, damping: 38, mass: 0.9 }}
    >
      <div className={styles.accent} />
      <header className={styles.header}>
        <div className={styles.eyebrow}>
          {kind && <span className={styles.kind}>{kindLabel(kind)}</span>}
          <span className="tabular">Record {eventId}</span>
        </div>
        <div className={styles.headerActions}>
          {point && <IconButton icon="pin" label="Center on map" size="sm" onClick={onLocate} />}
          <IconButton icon="close" label="Close details" size="sm" onClick={onClose} />
        </div>
      </header>

      <div ref={scroller} className={clsx(styles.body, 'scroll-area')}>
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.subtitle}>
          {detail ? (
            <>
              <span className="tabular">{formatEventDate(detail.occurredOn, detail.datePrecision)}</span>
              <span className={styles.sep} />
              <span className={clsx(detail.outcome === 'fatal' && styles.fatalText)}>
                {formatFatalities(detail.fatalities)}
              </span>
            </>
          ) : (
            point && <span className="tabular">{point.year}</span>
          )}
        </p>

        {!point && detail && !detail.location && (
          <div className={styles.unmapped}>
            <Icon name="info" size={15} />
            <span>No source gives a position for this record, so it is listed but not shown on the globe.</span>
          </div>
        )}

        {query.isError ? (
          <div className={styles.errorBox} role="alert">
            <p>This record could not be loaded.</p>
            <button type="button" onClick={() => void query.refetch()}>
              Try again
            </button>
          </div>
        ) : detail ? (
          <DetailBody detail={detail} onFitRoute={onFitRoute} />
        ) : (
          <DetailSkeleton />
        )}
      </div>
    </motion.aside>
  );
}
