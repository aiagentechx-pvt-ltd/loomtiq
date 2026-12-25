import { useState } from 'react';
import { holdReleasedReasonCode, qualityHoldReasonCode } from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';

/** The words of a status reason, or its code when the edition does not list it. */
export type ReasonWords = (code: string) => string;

/** The reasons a person can hold stock for, and the words of every reason a line or a movement shows. */
export function useHoldReasons(api: Pick<InventoryReadApi, 'holdReasons'>) {
  const t = useMessages();
  // Each loader is a new function, so setting one again reads the reasons again.
  const newLoader = () => () => api.holdReasons();
  const [loadReasons, setLoadReasons] = useState(newLoader);
  const reasonList = useLoaded(loadReasons);

  const wordsOf: ReasonWords = (code) => {
    if (code === qualityHoldReasonCode) return t('inventory.holdReason.quality');
    if (code === holdReleasedReasonCode) return t('inventory.holdReason.released');
    const listed = reasonList.kind === 'ready' ? reasonList.value.reasons : [];
    return listed.find((reason) => reason.code === code)?.label ?? code;
  };
  return { reasonList, wordsOf, retry: () => setLoadReasons(newLoader) };
}

export type HoldReasonRead = ReturnType<typeof useHoldReasons>;
