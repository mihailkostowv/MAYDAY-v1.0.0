import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { desktop } from '../services/desktop';
import { useImportStore } from '../state/importStore';

/** Relays import progress from the desktop backend and refreshes archive data when an import ends. */
export function useDesktopImports(): void {
  const queryClient = useQueryClient();
  const update = useImportStore((state) => state.update);

  useEffect(() => {
    if (!desktop) return undefined;
    let refresh = 0;
    let lastRefreshAt = 0;
    void desktop.listImports().then((statuses) => statuses.forEach(update));
    return desktop.onImportStatus((status) => {
      update(status);
      if (status.state === 'running') {
        const now = Date.now();
        if (status.kind === 'sync' && now - lastRefreshAt > 20_000) {
          lastRefreshAt = now;
          void queryClient.invalidateQueries({ queryKey: ['stats'] });
          void queryClient.invalidateQueries({ queryKey: ['points'] });
        }
        return;
      }
      window.clearTimeout(refresh);
      refresh = window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['stats'] });
        void queryClient.invalidateQueries({ queryKey: ['points'] });
        void queryClient.invalidateQueries({ queryKey: ['events'] });
        void queryClient.invalidateQueries({ queryKey: ['match'] });
      }, 300);
    });
  }, [queryClient, update]);
}
