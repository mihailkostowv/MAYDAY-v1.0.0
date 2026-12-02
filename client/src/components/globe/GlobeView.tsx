import type { EventRoute } from '@mayday/shared';
import { EVENT_KIND_LABELS, OUTCOME_LABELS } from '@mayday/shared';
import { useEffect, useRef } from 'react';
import { appConfig } from '../../config';
import { GlobeEngine } from '../../globe/GlobeEngine';
import { pointById, type IndexedPoint, type PointFilter, type PointsIndex } from '../../lib/pointsIndex';
import styles from './GlobeView.module.css';

export interface ViewPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface GlobeViewProps {
  index: PointsIndex | undefined;
  positions: Uint32Array | null;
  filter: Omit<PointFilter, 'allowedIds'>;
  allowedIds: ReadonlySet<number> | null;
  selected: IndexedPoint | null;
  selectionNonce: number;
  route: EventRoute | null;
  padding: ViewPadding;
  onSelect: (id: number) => void;
  onInteraction: () => void;
  onEngine: (engine: GlobeEngine | null) => void;
}

export function GlobeView({
  index,
  positions,
  filter,
  allowedIds,
  selected,
  selectionNonce,
  route,
  padding,
  onSelect,
  onInteraction,
  onEngine,
}: GlobeViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const engine = useRef<GlobeEngine | null>(null);
  const latest = useRef({ index, onSelect, onInteraction });
  latest.current = { index, onSelect, onInteraction };

  useEffect(() => {
    if (!container.current || !tooltip.current) return undefined;
    const instance = new GlobeEngine({
      container: container.current,
      tooltip: tooltip.current,
      basemap: appConfig.basemap,
      describe: (position) => {
        const current = latest.current.index;
        const id = current?.ids[position];
        const point = current && id !== undefined ? pointById(current, id) : null;
        if (!point) return null;
        return {
          title: point.title,
          meta: `${point.year} · ${EVENT_KIND_LABELS[point.kind]} · ${OUTCOME_LABELS[point.outcome]}`,
        };
      },
      onSelect: (id) => latest.current.onSelect(id),
      onInteraction: () => latest.current.onInteraction(),
    });
    engine.current = instance;
    onEngine(instance);
    return () => {
      onEngine(null);
      engine.current = null;
      instance.destroy();
    };
  }, [onEngine]);

  useEffect(() => {
    if (index) engine.current?.setPoints(index);
  }, [index]);

  useEffect(() => {
    if (!index || !positions) return;
    engine.current?.applyFilter(filter, allowedIds, positions);
  }, [index, positions, filter, allowedIds]);

  useEffect(() => {
    engine.current?.setPadding(padding, true);
  }, [padding]);

  useEffect(() => {
    const instance = engine.current;
    if (!instance) return;
    void instance.setSelection(
      selected ? { id: selected.id, lon: selected.lon, lat: selected.lat, heading: selected.heading } : null,
    );
  }, [selected]);

  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const selectedId = selected?.id ?? null;
  useEffect(() => {
    const target = selectedRef.current;
    if (selectedId === null || !target) return;
    engine.current?.flyTo(target.lon, target.lat);
  }, [selectionNonce, selectedId]);

  useEffect(() => {
    const instance = engine.current;
    if (!instance) return;
    if (!route || !selected) {
      void instance.setRoute(null);
      return;
    }
    void instance.setRoute({
      origin: route.origin,
      destination: route.destination,
      event: { lon: selected.lon, lat: selected.lat },
    });
  }, [route, selected]);

  return (
    <div className={styles.root}>
      <div ref={container} className={styles.map} />
      <div ref={tooltip} className={styles.tooltip} data-visible="false" role="tooltip">
        <span className={styles.tooltipTitle} />
        <span className={styles.tooltipMeta} />
      </div>
    </div>
  );
}
