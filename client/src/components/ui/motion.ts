import type { Transition } from 'motion/react';

export const springs = {
  panel: { type: 'spring', stiffness: 380, damping: 38, mass: 0.9 },
  snappy: { type: 'spring', stiffness: 560, damping: 42, mass: 0.7 },
  sheet: { type: 'spring', stiffness: 420, damping: 40, mass: 0.85 },
  gentle: { type: 'spring', stiffness: 260, damping: 30, mass: 1 },
} as const satisfies Record<string, Transition>;

export const dismiss: Transition = { duration: 0.18, ease: [0.4, 0, 1, 1] };
