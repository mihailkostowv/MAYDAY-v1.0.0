import clsx from 'clsx';
import { motion } from 'motion/react';
import { useId, useRef, type KeyboardEvent } from 'react';
import styles from './SegmentedControl.module.css';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}

export const spring = { type: 'spring', stiffness: 520, damping: 40, mass: 0.8 } as const;

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
  className,
}: SegmentedControlProps<T>) {
  const layoutId = useId();
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const current = options.findIndex((option) => option.value === value);
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const next = (current + delta + options.length) % options.length;
    onChange(options[next]!.value);
    buttons.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={clsx(styles.root, styles[size], className)}
      onKeyDown={onKeyDown}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            className={clsx(styles.segment, active && styles.active)}
            onClick={() => onChange(option.value)}
          >
            {active && <motion.span layoutId={layoutId} className={styles.thumb} transition={spring} />}
            <span className={styles.label}>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
