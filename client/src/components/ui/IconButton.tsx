import clsx from 'clsx';
import type { ButtonHTMLAttributes, Ref } from 'react';
import { Icon, type IconName } from './Icon';
import styles from './IconButton.module.css';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  label: string;
  size?: 'sm' | 'md';
  variant?: 'plain' | 'glass';
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({ icon, label, size = 'md', variant = 'plain', className, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={clsx(styles.button, styles[size], styles[variant], className)}
      {...props}
    >
      <Icon name={icon} size={size === 'sm' ? 14 : 17} />
    </button>
  );
}
