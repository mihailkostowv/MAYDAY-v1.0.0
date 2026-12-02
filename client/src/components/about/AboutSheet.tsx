import type { ArchiveStats } from '@mayday/shared';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { formatInteger } from '../../lib/format';
import { IconButton } from '../ui/IconButton';
import styles from './AboutSheet.module.css';

export interface AboutSheetProps {
  stats: ArchiveStats | undefined;
  onClose: () => void;
}

const SECTIONS = [
  {
    title: 'What the archive contains',
    body: 'MAYDAY brings together documented aviation accidents, serious incidents, hijackings, attacks on aircraft and combat losses from 1939 onward. Each entry on the globe is a single occurrence, assembled from every source that describes it.',
  },
  {
    title: 'How records are merged',
    body: 'Sources are ingested independently and normalised into a shared schema. Records are matched on date, distance, registration, flight number, aircraft family, operator and fatality counts. Confident matches are merged into one event; borderline matches are kept separate and queued for review, so a duplicate is preferred over a wrong merge.',
  },
  {
    title: 'Which value wins',
    body: 'When sources disagree, official investigation bodies take precedence over curated databases, which take precedence over community data. Coordinates prefer the most precise position reported. The confidence score reflects source reliability, corroboration and positional precision.',
  },
  {
    title: 'Positions, routes and headings',
    body: 'Positions are those reported by the sources and may be approximate. Older records often lack coordinates entirely and appear only in the list. Route lines are great-circle connections from the departure airport to the event position, not flight tracks, and plane icons point along that line only when no heading was reported.',
  },
  {
    title: 'Limitations',
    body: 'Coverage is uneven across countries and decades, particularly for military losses and the early post-war period. Counts in the archive should not be read as complete statistics.',
  },
] as const;

export function AboutSheet({ stats, onClose }: AboutSheetProps) {
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => previous?.focus();
  }, []);

  return (
    <motion.div
      className={styles.backdrop}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      <motion.section
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        className={clsx(styles.sheet, 'glass')}
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 380, damping: 34 }}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>About the archive</p>
            <h2 id="about-title" className={styles.title}>
              A careful record of aviation loss
            </h2>
          </div>
          <IconButton ref={closeButton} icon="close" label="Close" onClick={onClose} />
        </header>

        <div className={clsx(styles.content, 'scroll-area')}>
          {stats && (
            <div className={styles.figures}>
              <div>
                <span className="tabular">{formatInteger(stats.total)}</span>
                <small>events</small>
              </div>
              <div>
                <span className="tabular">{formatInteger(stats.mapped)}</span>
                <small>with coordinates</small>
              </div>
              <div>
                <span className="tabular">
                  {stats.yearMin}–{stats.yearMax}
                </span>
                <small>time span</small>
              </div>
            </div>
          )}

          {SECTIONS.map((section) => (
            <section key={section.title} className={styles.section}>
              <h3>{section.title}</h3>
              <p>{section.body}</p>
            </section>
          ))}

          {stats && stats.sources.length > 0 && (
            <section className={styles.section}>
              <h3>Sources in this deployment</h3>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Source</th>
                    <th scope="col">Events</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.sources.map((source) => (
                    <tr key={source.code}>
                      <td>{source.name}</td>
                      <td className="tabular">{formatInteger(source.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className={styles.section}>
            <h3>Data attribution</h3>
            <p>
              NTSB data is a work of the United States Government. Wikidata content is available under CC0. Aviation
              Safety Network data is used under licence. Satellite imagery is provided by Esri and its partners.
            </p>
          </section>
        </div>
      </motion.section>
    </motion.div>
  );
}
