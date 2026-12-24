import { useCallback, useEffect, useRef, useState } from 'react';
import type { Health } from '@loomtiq/contracts';
import type { IntegrationApi } from './integration-api';

/** The health of every connection. A new read keeps the last rows on screen until it ends. */
export function useConnectionHealth(api: Pick<IntegrationApi, 'health'>) {
  const [rows, setRows] = useState<Health['rows']>([]);
  const [hasFailed, setHasFailed] = useState(false);

  const latestRead = useRef(0);

  const read = useCallback(async () => {
    latestRead.current += 1;
    const thisRead = latestRead.current;
    // A slow answer must not replace the one of a later read.
    const isLatest = () => thisRead === latestRead.current;
    try {
      const health = await api.health();
      if (isLatest()) {
        setRows(health.rows);
        setHasFailed(false);
      }
    } catch {
      // The queue does not need the health, so the page only says that this part is missing.
      if (isLatest()) {
        setHasFailed(true);
      }
    }
  }, [api]);

  useEffect(() => {
    void read();
  }, [read]);

  return { rows, hasFailed, read };
}
