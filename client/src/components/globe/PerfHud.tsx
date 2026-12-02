import { useEffect, useRef } from 'react';
import { FrameMonitor } from '../../lib/frameMonitor';
import styles from './PerfHud.module.css';

/** Frame-pacing overlay, enabled with `?perf` or Shift+P, that updates its text outside React. */
export function PerfHud() {
  const output = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const monitor = new FrameMonitor();
    monitor.start();
    const interval = window.setInterval(() => {
      const stats = monitor.stats();
      if (!output.current) return;
      output.current.textContent = [
        `${stats.fps.toFixed(0).padStart(3)} fps   display ${stats.refreshRate} Hz`,
        `p50 ${stats.p50.toFixed(1)} ms   p95 ${stats.p95.toFixed(1)} ms   p99 ${stats.p99.toFixed(1)} ms`,
        `dropped ${(stats.dropped * 100).toFixed(1)}%   budget ${(1000 / (stats.refreshRate || 60)).toFixed(1)} ms`,
      ].join('\n');
    }, 500);
    return () => {
      window.clearInterval(interval);
      monitor.stop();
    };
  }, []);

  return <pre ref={output} className={styles.hud} aria-hidden="true" />;
}
