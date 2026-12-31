import { useRef, useState } from 'react';
import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import { newCommandId, useIntentCommandId } from '@loomtiq/ui/form';
import type { ShortLifeRefusal } from './short-life-refusal';

/** The receiving page (`work`) or the page that reviews the counts before confirming (`review`). */
export type ReceivingView = 'work' | 'review';

/** The discard dialog, its reason, and the command id of a discard until the server judges it. */
function useDiscardDialogState() {
  const [discardOpen, setDiscardOpen] = useState(false);
  const [discardReason, setDiscardReason] = useState('');
  const discardIntent = useIntentCommandId();
  return { discardOpen, setDiscardOpen, discardReason, setDiscardReason, discardIntent };
}

/** Local UI state for the receiving workspace (ids, busy flags, dialogs). */
export function useReceivingUiState() {
  const [goodsReceiptId, setGoodsReceiptId] = useState<string | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [expandedRowKey, setExpandedRowKey] = useState<string | null>(null);
  const [discrepancyRowKey, setDiscrepancyRowKey] = useState<string | null>(null);
  const [view, setView] = useState<ReceivingView>('work');
  const [reviewOpened, setReviewOpened] = useState(false);
  const [savedDraft, setSavedDraft] = useState<GoodsReceiptDetail | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [draftDiscarded, setDraftDiscarded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [shortLifeRefusal, setShortLifeRefusal] = useState<ShortLifeRefusal | null>(null);
  const shortLifeIntent = useIntentCommandId();
  const saveIntent = useIntentCommandId();
  const [confirmedNumber, setConfirmedNumber] = useState<string | null>(null);
  const discardDialog = useDiscardDialogState();
  const [confirmCommandId] = useState(() => newCommandId());
  const [confirmedOnce, setConfirmedOnce] = useState(false);
  const confirmLock = useRef(false);
  return {
    goodsReceiptId,
    setGoodsReceiptId,
    version,
    setVersion,
    expandedRowKey,
    setExpandedRowKey,
    discrepancyRowKey,
    setDiscrepancyRowKey,
    view,
    setView,
    reviewOpened,
    setReviewOpened,
    savedDraft,
    setSavedDraft,
    savedAt,
    setSavedAt,
    draftDiscarded,
    setDraftDiscarded,
    busy,
    setBusy,
    actionError,
    setActionError,
    shortLifeRefusal,
    setShortLifeRefusal,
    shortLifeIntent,
    saveIntent,
    confirmedNumber,
    setConfirmedNumber,
    ...discardDialog,
    confirmCommandId,
    confirmedOnce,
    setConfirmedOnce,
    confirmLock,
  };
}
