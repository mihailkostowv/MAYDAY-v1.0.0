import { Component, type ReactNode } from 'react';
import styles from './GlobeBoundary.module.css';

export function supportsWebGL2(): boolean {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

export function GlobeUnavailable({ reason }: { reason: string }) {
  return (
    <div className={styles.root}>
      <div className={styles.unavailable} role="status">
        <p className={styles.unavailableTitle}>The globe cannot be displayed</p>
        <p className={styles.unavailableBody}>{reason} The archive list, search and record details still work.</p>
      </div>
    </div>
  );
}

interface BoundaryState {
  failed: boolean;
}

/** Keeps the rest of the interface usable if the WebGL view fails at runtime. */
export class GlobeBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  override render() {
    if (this.state.failed) return <GlobeUnavailable reason="The graphics device stopped responding." />;
    return this.props.children;
  }
}
