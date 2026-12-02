import { useEffect, useRef } from 'react';

export interface Hotkey {
  key: string;
  meta?: boolean;
  shift?: boolean;
  allowInInputs?: boolean;
  handler: (event: KeyboardEvent) => void;
}

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function useHotkeys(hotkeys: Hotkey[]): void {
  const latest = useRef(hotkeys);
  latest.current = hotkeys;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      for (const hotkey of latest.current) {
        if (event.key.toLowerCase() !== hotkey.key.toLowerCase()) continue;
        const modifier = event.metaKey || event.ctrlKey;
        if (Boolean(hotkey.meta) !== modifier) continue;
        if (hotkey.shift !== undefined && hotkey.shift !== event.shiftKey) continue;
        if (!hotkey.allowInInputs && !hotkey.meta && isEditable(event.target)) continue;
        hotkey.handler(event);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
