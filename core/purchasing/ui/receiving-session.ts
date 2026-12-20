import { useCallback, useEffect, useState } from 'react';
import {
  purchasingCommandErrors,
  purchasingLimits,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type PurchaseOrderDetail,
} from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import {
  confirmReceipt as runConfirm,
  discardDraft as runDiscard,
  saveDraft as runSave,
  type DraftHandles,
} from './receiving-actions-logic';
import { usePhotoList, type PhotoList } from './photo-picker';
import {
  applyDraft,
  discrepancyPhotoCount,
  linesFromExpected,
  withTolerance,
} from './receiving-draft';
import type { ReceivingLineState } from './receiving-line';
import { useReceivingUiState } from './receiving-ui-state';

type ReceivingLoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'missing' }
  | {
      kind: 'ready';
      value: {
        expected: ExpectedReceiptDetail;
        orders: Map<string, PurchaseOrderDetail>;
        /** The draft the expected receipt already has open, if any. */
        draft: GoodsReceiptDetail | null;
      };
    };

export interface ReceivingSession {
  loadState: ReceivingLoadState;
  lines: ReceivingLineState[];
  expandedLine: string | null;
  discrepancyLineId: string | null;
  goodsReceiptId: string | null;
  /** The instant of the last save that went through this session; null before one. */
  savedAt: string | null;
  /** True once the draft this page loaded was discarded here. */
  draftDiscarded: boolean;
  busy: boolean;
  actionError: string | null;
  confirmedNumber: string | null;
  discardOpen: boolean;
  discardReason: string;
  /**
   * The save was refused because another clerk's draft is open for this delivery. The server
   * refuses by message only, so the message is what tells this refusal apart.
   */
  draftAlreadyOpen: boolean;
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
  /** Loads the page again, which opens the draft that is open now. */
  reload: () => void;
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
    const draft = expected.openGoodsReceiptId
      ? await api.goodsReceipt(expected.openGoodsReceiptId)
      : null;
    if (expected.openGoodsReceiptId && !draft) {
      throw new Error(`Open goods receipt ${expected.openGoodsReceiptId} was not found.`);
    }
    return { expected, orders, draft };
  }, [api, expectedReceiptId]);

  const [loadState, setLoadState] = useState<ReceivingLoadState>({ kind: 'loading' });
  const [lines, setLines] = useState<ReceivingLineState[]>([]);
  const [loadCount, setLoadCount] = useState(0);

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
        const fromExpected = linesFromExpected(value.expected, value.orders, defaultLocationId);
        setLines(value.draft ? applyDraft(fromExpected, value.draft) : fromExpected);
        setLoadState({ kind: 'ready', value });
      },
      () => {
        if (!stale) setLoadState({ kind: 'failed' });
      },
    );
    return () => {
      stale = true;
    };
  }, [load, defaultLocationId, loadCount]);

  const draft = loadState.kind === 'ready' ? loadState.value.draft : null;
  return { loadState, draft, lines, setLines, reload: () => setLoadCount((count) => count + 1) };
}

function draftHandlesFor(args: {
  api: PurchasingReceivingApi;
  lines: ReceivingLineState[];
  expected: ExpectedReceiptDetail;
  ui: ReturnType<typeof useReceivingUiState>;
  invalidQuantity: string;
  reasonsMissingText: (packageCodes: string) => string;
  photos: PhotoList;
  setLines: (update: (current: ReceivingLineState[]) => ReceivingLineState[]) => void;
}): DraftHandles {
  return {
    api: args.api,
    lines: args.lines,
    expected: args.expected,
    goodsReceiptId: args.ui.goodsReceiptId,
    version: args.ui.version,
    invalidQuantity: args.invalidQuantity,
    reasonsMissingText: args.reasonsMissingText,
    photoFileIds: args.photos.fileIds,
    markPhotosSaved: args.photos.markSaved,
    setSavedAt: args.ui.setSavedAt,
    setDraftDiscarded: args.ui.setDraftDiscarded,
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
  reload: () => void;
}) {
  return {
    reload: () => {
      args.ui.setActionError(null);
      args.ui.setSavedAt(null);
      args.ui.setDraftDiscarded(false);
      args.reload();
    },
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

function photoRoomForDiscrepancy(onDiscrepancies: number, onReceipt: number): number {
  return Math.min(
    purchasingLimits.photosPerDiscrepancyMax,
    purchasingLimits.photosPerReceiptMax - onDiscrepancies - onReceipt,
  );
}

/** Carries the open draft's id, version and photos into the session when a load brings one. */
function useAdoptOpenDraft(
  draft: GoodsReceiptDetail | null,
  ui: ReturnType<typeof useReceivingUiState>,
  photos: PhotoList,
) {
  const { setGoodsReceiptId, setVersion } = ui;
  const { showSaved } = photos;
  useEffect(() => {
    if (!draft) return;
    setGoodsReceiptId(draft.id);
    setVersion(draft.version);
    showSaved(draft.photoFileIds);
  }, [draft, setGoodsReceiptId, setVersion, showSaved]);
}

export function useReceivingSession(args: {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  defaultLocationId: string;
  onConfirmed: (goodsReceiptId: string) => void;
}): ReceivingSession {
  const t = useMessages();
  const ui = useReceivingUiState();
  const loaded = useLoadedReceiving(args.api, args.expectedReceiptId, args.defaultLocationId);
  const onDiscrepancies = discrepancyPhotoCount(loaded.lines);
  const receiptPhotos = usePhotoList(
    (file) => args.api.uploadPhoto(file),
    purchasingLimits.photosPerReceiptMax - onDiscrepancies,
  );
  useAdoptOpenDraft(loaded.draft, ui, receiptPhotos);
  const editors = lineEditors(loaded.lines, loaded.setLines, () => ui.setDiscrepancyLineId(null));
  const commands = sessionCommands({
    loadState: loaded.loadState,
    draftHandles: (expected) =>
      draftHandlesFor({
        api: args.api,
        lines: loaded.lines,
        expected,
        ui,
        invalidQuantity: t('purchasing.receiving.invalidQuantity'),
        reasonsMissingText: (packages) => t('purchasing.packages.confirmRefused', { packages }),
        photos: receiptPhotos,
        setLines: loaded.setLines,
      }),
    ui,
    onConfirmed: args.onConfirmed,
    loadError: t('purchasing.receiving.error'),
    reload: loaded.reload,
  });
  return {
    loadState: loaded.loadState,
    lines: loaded.lines,
    expandedLine: ui.expandedLine,
    discrepancyLineId: ui.discrepancyLineId,
    goodsReceiptId: ui.goodsReceiptId,
    savedAt: ui.savedAt,
    draftDiscarded: ui.draftDiscarded,
    busy: ui.busy,
    actionError: ui.actionError,
    confirmedNumber: ui.confirmedNumber,
    discardOpen: ui.discardOpen,
    discardReason: ui.discardReason,
    draftAlreadyOpen: ui.actionError === purchasingCommandErrors.draftAlreadyOpen.message,
    receiptPhotos,
    discrepancyPhotoLimit: photoRoomForDiscrepancy(onDiscrepancies, receiptPhotos.photos.length),
    setExpandedLine: ui.setExpandedLine,
    setDiscrepancyLineId: ui.setDiscrepancyLineId,
    setDiscardOpen: ui.setDiscardOpen,
    setDiscardReason: ui.setDiscardReason,
    ...editors,
    ...commands,
  };
}
