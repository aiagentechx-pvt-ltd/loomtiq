import { useCallback, useEffect, useState } from 'react';
import type { InboundSummary } from '@loomtiq/contracts';
import type { InboundTab } from './inbound-tabs';
import type { PurchasingReadApi } from './purchasing-read-api';

export type InboundSummaryState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; value: InboundSummary };

/** The count a tab shows, or null while the summary is not ready or the tab has none. */
export function inboundTabCount(tab: InboundTab, summary: InboundSummaryState): number | null {
  if (summary.kind !== 'ready' || tab.countField === null) {
    return null;
  }
  return summary.value[tab.countField];
}

/**
 * Loads the inbound summary once, and again on `refresh`. A refresh keeps the counts on screen
 * until the new ones arrive, so the tabs do not flash.
 */
export function useInboundSummary(api: PurchasingReadApi) {
  const [state, setState] = useState<InboundSummaryState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isStale = false;
    api.inboundSummary().then(
      (value) => {
        if (!isStale) {
          setState({ kind: 'ready', value });
        }
      },
      () => {
        if (!isStale) {
          setState({ kind: 'failed' });
        }
      },
    );
    return () => {
      isStale = true;
    };
  }, [api, attempt]);

  const refresh = useCallback(() => {
    setAttempt((previous) => previous + 1);
  }, []);

  return { state, refresh };
}
