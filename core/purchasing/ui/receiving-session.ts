import { useCallback, useEffect, useState } from 'react';
import {
  purchasingLimits,
  type ExpectedReceiptDetail,
  type PurchaseOrderDetail,
} from '@loomtiq/contracts';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import {
  confirmReceipt as runConfirm,
  discardDraft as runDiscard,
  saveDraft as runSave,
  type DraftHandles,
} from './receiving-actions-logic';
import { usePhotoList, type PhotoList } from './photo-picker';
import { discrepancyPhotoCount, linesFromExpected, withTolerance } from './receiving-draft';
import type { ReceivingLineState } from './receiving-line';
import { useReceivingUiState } from './receiving-ui-state';

type ReceivingLoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'missing' }
  | {
      kind: 'ready';
      value: { expected: ExpectedReceiptDetail; orders: Map<string, PurchaseOrderDetail> };
    };

export interface ReceivingSession {
  loadState: ReceivingLoadState;
  lines: ReceivingLineState[];
  expandedLine: string | null;
  discrepancyLineId: string | null;
  goodsReceiptId: string | null;
  busy: boolean;
  actionError: string | null;
  confirmedNumber: string | null;
  discardOpen: boolean;
  discardReason: string;
  receiptPhotos: PhotoList;
  /** How many photos one new discrepancy may still take. */
  discrepancyPhotoLimit: number;
  setExpandedLine: (value: string | null | ((current: string | null) => string | null)) => void;
  setDiscrepancyLineId: (value: string | null) => void;
  setDiscardOpen: (value: boolean) => void;
  setDiscardReason: (value: string) => void;
  updateLine: (next: ReceivingLineState) => void;
  addDiscrepancy: (lineId: string, discrepancy: DiscrepancyDraft) => void;
  saveDraft: () => Promise<string | null>;
  confirmReceipt: () => Promise<void>;
  discardDraft: () => Promise<void>;
}

function useLoadedReceiving(
  api: PurchasingReceivingApi,
  expectedReceiptId: string,
  defaultLocationId: string,
) {
  const load = useCallback(async () => {
    const expected = await api.expectedReceipt(expectedReceiptId);
    if (!expected) return null;
    const orders = new Map<string, PurchaseOrderDetail>();
    for (const orderId of new Set(expected.lines.map((line) => line.purchaseOrder.id))) {
      const order = await api.purchaseOrder(orderId);
      if (order) orders.set(orderId, order);
    }
    return { expected, orders };
  }, [api, expectedReceiptId]);

  const [loadState, setLoadState] = useState<ReceivingLoadState>({ kind: 'loading' });
  const [lines, setLines] = useState<ReceivingLineState[]>([]);

  useEffect(() => {
    let stale = false;
    setLoadState({ kind: 'loading' });
    load().then(
      (value) => {
        if (stale) return;
        if (!value) {
          setLoadState({ kind: 'missing' });
          return;
        }
        setLines(linesFromExpected(value.expected, value.orders, defaultLocationId));
        setLoadState({ kind: 'ready', value });
      },
      () => {
        if (!stale) setLoadState({ kind: 'failed' });
      },
    );
    return () => {
      stale = true;
    };
  }, [load, defaultLocationId]);

  return { loadState, lines, setLines };
}

function draftHandlesFor(args: {
  api: PurchasingReceivingApi;
  lines: ReceivingLineState[];
  expected: ExpectedReceiptDetail;
  ui: ReturnType<typeof useReceivingUiState>;
  timeZone: string;
  invalidQuantity: string;
  photos: PhotoList;
  setLines: (update: (current: ReceivingLineState[]) => ReceivingLineState[]) => void;
}): DraftHandles {
  return {
    api: args.api,
    lines: args.lines,
    expected: args.expected,
    goodsReceiptId: args.ui.goodsReceiptId,
    version: args.ui.version,
    timeZone: args.timeZone,
    invalidQuantity: args.invalidQuantity,
    photoFileIds: args.photos.fileIds,
    markPhotosSaved: args.photos.markSaved,
    setBusy: args.ui.setBusy,
    setActionError: args.ui.setActionError,
    setGoodsReceiptId: args.ui.setGoodsReceiptId,
    setVersion: args.ui.setVersion,
    setLines: args.setLines,
    setConfirmedNumber: args.ui.setConfirmedNumber,
  };
}

function sessionCommands(args: {
  loadState: ReceivingLoadState;
  draftHandles: (expected: ExpectedReceiptDetail) => DraftHandles;
  ui: ReturnType<typeof useReceivingUiState>;
  onConfirmed: (goodsReceiptId: string) => void;
  loadError: string;
}) {
  return {
    saveDraft: async () => {
      if (args.loadState.kind !== 'ready') {
        args.ui.setActionError(args.loadError);
        return null;
      }
      return runSave(args.draftHandles(args.loadState.value.expected));
    },
    confirmReceipt: async () => {
      if (args.loadState.kind !== 'ready') return;
      await runConfirm({
        handles: args.draftHandles(args.loadState.value.expected),
        confirmCommandId: args.ui.confirmCommandId,
        confirmLock: args.ui.confirmLock,
        confirmedOnce: args.ui.confirmedOnce,
        onConfirmed: args.onConfirmed,
        setConfirmedOnce: args.ui.setConfirmedOnce,
      });
    },
    discardDraft: async () => {
      if (args.loadState.kind !== 'ready') {
        args.ui.setDiscardOpen(false);
        return;
      }
      await runDiscard({
        handles: args.draftHandles(args.loadState.value.expected),
        discardReason: args.ui.discardReason,
        setDiscardOpen: args.ui.setDiscardOpen,
      });
    },
  };
}

function lineEditors(
  lines: ReceivingLineState[],
  setLines: (update: (current: ReceivingLineState[]) => ReceivingLineState[]) => void,
  clearDiscrepancy: () => void,
) {
  function updateLine(next: ReceivingLineState) {
    const updated = withTolerance(next);
    setLines((current) =>
      current.map((line) =>
        line.purchaseOrderLineId === updated.purchaseOrderLineId ? updated : line,
      ),
    );
  }
  function addDiscrepancy(lineId: string, discrepancy: DiscrepancyDraft) {
    const current = lines.find((line) => line.purchaseOrderLineId === lineId);
    if (!current) return;
    updateLine({ ...current, discrepancies: [...current.discrepancies, discrepancy] });
    clearDiscrepancy();
  }
  return { updateLine, addDiscrepancy };
}

export function useReceivingSession(args: {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  defaultLocationId: string;
  onConfirmed: (goodsReceiptId: string) => void;
}): ReceivingSession {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ui = useReceivingUiState();
  const loaded = useLoadedReceiving(args.api, args.expectedReceiptId, args.defaultLocationId);
  const onDiscrepancies = discrepancyPhotoCount(loaded.lines);
  const receiptPhotos = usePhotoList(
    (file) => args.api.uploadPhoto(file),
    purchasingLimits.photosPerReceiptMax - onDiscrepancies,
  );
  const discrepancyPhotoLimit = Math.min(
    purchasingLimits.photosPerDiscrepancyMax,
    purchasingLimits.photosPerReceiptMax - onDiscrepancies - receiptPhotos.photos.length,
  );
  const editors = lineEditors(loaded.lines, loaded.setLines, () => ui.setDiscrepancyLineId(null));
  const commands = sessionCommands({
    loadState: loaded.loadState,
    draftHandles: (expected) =>
      draftHandlesFor({
        api: args.api,
        lines: loaded.lines,
        expected,
        ui,
        timeZone,
        invalidQuantity: t('purchasing.receiving.invalidQuantity'),
        photos: receiptPhotos,
        setLines: loaded.setLines,
      }),
    ui,
    onConfirmed: args.onConfirmed,
    loadError: t('purchasing.receiving.error'),
  });
  return {
    loadState: loaded.loadState,
    lines: loaded.lines,
    expandedLine: ui.expandedLine,
    discrepancyLineId: ui.discrepancyLineId,
    goodsReceiptId: ui.goodsReceiptId,
    busy: ui.busy,
    actionError: ui.actionError,
    confirmedNumber: ui.confirmedNumber,
    discardOpen: ui.discardOpen,
    discardReason: ui.discardReason,
    receiptPhotos,
    discrepancyPhotoLimit,
    setExpandedLine: ui.setExpandedLine,
    setDiscrepancyLineId: ui.setDiscrepancyLineId,
    setDiscardOpen: ui.setDiscardOpen,
    setDiscardReason: ui.setDiscardReason,
    ...editors,
    ...commands,
  };
}
