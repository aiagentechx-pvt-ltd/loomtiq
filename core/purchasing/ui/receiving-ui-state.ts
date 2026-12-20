import { useRef, useState } from 'react';
import { newCommandId } from '@loomtiq/ui/form';

/** Local UI state for the receiving workspace (ids, busy flags, dialogs). */
export function useReceivingUiState() {
  const [goodsReceiptId, setGoodsReceiptId] = useState<string | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [expandedLine, setExpandedLine] = useState<string | null>(null);
  const [discrepancyLineId, setDiscrepancyLineId] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [draftDiscarded, setDraftDiscarded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmedNumber, setConfirmedNumber] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [discardReason, setDiscardReason] = useState('');
  const [confirmCommandId] = useState(() => newCommandId());
  const [confirmedOnce, setConfirmedOnce] = useState(false);
  const confirmLock = useRef(false);
  return {
    goodsReceiptId,
    setGoodsReceiptId,
    version,
    setVersion,
    expandedLine,
    setExpandedLine,
    discrepancyLineId,
    setDiscrepancyLineId,
    savedAt,
    setSavedAt,
    draftDiscarded,
    setDraftDiscarded,
    busy,
    setBusy,
    actionError,
    setActionError,
    confirmedNumber,
    setConfirmedNumber,
    discardOpen,
    setDiscardOpen,
    discardReason,
    setDiscardReason,
    confirmCommandId,
    confirmedOnce,
    setConfirmedOnce,
    confirmLock,
  };
}
