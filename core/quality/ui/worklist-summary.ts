import { useEffect, useState } from 'react';
import type { WorklistSummary } from '@loomtiq/contracts';
import type { QualityReadApi } from './quality-read-api';

export interface WorklistSummaryState {
  readonly summary: WorklistSummary | null;
  readonly failed: boolean;
}

/** Loads the figures above the board. A failure leaves the board and marks the tiles. */
export function useWorklistSummary(api: QualityReadApi, loadCount: number): WorklistSummaryState {
  const [summary, setSummary] = useState<WorklistSummary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    api.worklistSummary().then(
      (next) => {
        if (!cancelled) {
          setSummary(next);
        }
      },
      () => {
        if (!cancelled) {
          setSummary(null);
          setFailed(true);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, loadCount]);

  return { summary, failed };
}
