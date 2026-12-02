import type { SourceReference } from '@mayday/shared';
import { formatRetrieved } from '../../lib/format';
import { Icon } from '../ui/Icon';
import styles from './EventDetailPanel.module.css';

const RELIABILITY_LABELS = ['Synthetic', 'Unverified', 'Low', 'Community', 'Curated', 'Official'];

export function SourceList({ sources }: { sources: SourceReference[] }) {
  return (
    <ul className={styles.sources}>
      {sources.map((source) => (
        <li key={`${source.code}:${source.externalId}`} className={styles.source}>
          <div className={styles.sourceMain}>
            <span className={styles.sourceName}>{source.name}</span>
            <span className={styles.sourceMeta}>
              <span className={styles.reliability} title={`Reliability ${source.reliability} of 5`}>
                {Array.from({ length: 5 }, (_, index) => (
                  <i key={index} data-on={index < source.reliability || undefined} />
                ))}
              </span>
              {RELIABILITY_LABELS[source.reliability] ?? 'Source'} · {source.externalId} · Retrieved{' '}
              {formatRetrieved(source.retrievedAt)}
              {source.matchScore !== null && ` · Match ${Math.round(source.matchScore * 100)}%`}
            </span>
          </div>
          {source.url && (
            <a
              className={styles.sourceLink}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${source.name} record`}
            >
              <Icon name="external" size={14} />
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
