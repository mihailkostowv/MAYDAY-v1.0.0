import clsx from 'clsx';
import { animate, motion, useDragControls, useMotionValue, type PanInfo } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { springs } from '../ui/motion';
import styles from './Sidebar.module.css';

export const SHEET_SNAPS = [0.18, 0.52, 0.88] as const;

export interface SidebarFrameProps {
  compact: boolean;
  open: boolean;
  offset: number;
  viewportHeight: number;
  onSnapChange?: (fraction: number) => void;
  className?: string;
  children: ReactNode;
}

/**
 * Hosts the explorer either as a floating drawer that springs in from the left, or on
 * narrow screens as a bottom sheet that can be dragged between three snap points.
 */
export function SidebarFrame({
  compact,
  open,
  offset,
  viewportHeight,
  onSnapChange,
  className,
  children,
}: SidebarFrameProps) {
  const controls = useDragControls();
  const sheetHeight = Math.round(viewportHeight * SHEET_SNAPS[SHEET_SNAPS.length - 1]!);
  const snapRef = useRef<number>(SHEET_SNAPS[1]);
  const y = useMotionValue(sheetHeight - viewportHeight * SHEET_SNAPS[1]);

  useLayoutEffect(() => {
    if (compact) y.set(sheetHeight - viewportHeight * snapRef.current);
  }, [compact, sheetHeight, viewportHeight, y]);

  useEffect(() => {
    if (compact) onSnapChange?.(snapRef.current);
  }, [compact, onSnapChange]);

  if (!compact) {
    return (
      <motion.aside
        className={clsx(styles.sidebar, 'glass', className)}
        aria-label="Archive explorer"
        aria-hidden={!open || undefined}
        inert={!open || undefined}
        initial={false}
        animate={{ x: open ? 0 : -offset, opacity: open ? 1 : 0, scale: open ? 1 : 0.985 }}
        transition={springs.panel}
      >
        {children}
      </motion.aside>
    );
  }

  const settle = (_event: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) => {
    const projected = y.get() + info.velocity.y * 0.18;
    const visible = (sheetHeight - projected) / viewportHeight;
    const target = SHEET_SNAPS.reduce((best, snap) =>
      Math.abs(snap - visible) < Math.abs(best - visible) ? snap : best,
    );
    snapRef.current = target;
    onSnapChange?.(target);
    void animate(y, sheetHeight - viewportHeight * target, { ...springs.sheet, velocity: info.velocity.y });
  };

  return (
    <motion.aside
      className={clsx(styles.sidebar, styles.sheet, 'glass', className)}
      aria-label="Archive explorer"
      style={{ y, height: sheetHeight }}
      drag="y"
      dragControls={controls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: sheetHeight - viewportHeight * SHEET_SNAPS[0] }}
      dragElastic={0.06}
      dragMomentum={false}
      onDragEnd={settle}
    >
      <div
        className={styles.grabber}
        onPointerDown={(event) => controls.start(event)}
        role="presentation"
        aria-hidden="true"
      >
        <span />
      </div>
      {children}
    </motion.aside>
  );
}
