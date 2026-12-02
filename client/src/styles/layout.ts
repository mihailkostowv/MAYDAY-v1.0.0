import type { CSSProperties } from 'react';

export const LAYOUT = {
  topbarHeight: 52,
  inset: 12,
  sidebarWidth: 372,
  detailWidth: 404,
  compactSidebarRatio: 0.58,
  compactDetailRatio: 0.72,
} as const;

export const layoutVariables = {
  '--topbar-height': `${LAYOUT.topbarHeight}px`,
  '--inset': `${LAYOUT.inset}px`,
  '--sidebar-width': `${LAYOUT.sidebarWidth}px`,
  '--detail-width': `${LAYOUT.detailWidth}px`,
} as CSSProperties;
