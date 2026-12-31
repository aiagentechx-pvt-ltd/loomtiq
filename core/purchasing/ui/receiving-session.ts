import { useCallback, useEffect, useState } from 'react';
import {
  purchasingCommandErrors,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type PurchaseOrderDetail,
  type SupplierClaim,
} from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import { readReplaceableClaims } from './claim-replacement-logic';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import {
  confirmReceipt as runConfirm,
  discardDraft as runDiscard,
  readConfirmedNumberAgain as runReadAgain,
  saveDraft as runSave,
  saveDraftForReview as runSaveForReview,
  type DraftHandles,
} from './receiving-actions-logic';
import type { PhotoList } from './photo-picker';
import { issueReader, useSessionPhotos } from './receiving-session-photos';
import { useReceiptNote, type ReceiptNote } from './receipt-note';
import { startingLines } from './receiving-draft';
import { lineEditors } from './receiving-line-editors';
import type { ReceivingLineState } from './receiving-line';
import type { DraftPackageIssues } from './use-flag-package-issue';
import type { ShortLifeRefusal } from './short-life-refusal';
import { useReceivingUiState, type ReceivingView } from './receiving-ui-state';
import { useReviewState } from './receiving-view-effects';
import type { SupplierClaimsApi } from './supplier-claims-api';
import type { ConfirmMode, DiscrepancyDisposition } from './review-decision-rows';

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
        /** The supplier's claims that goods can still settle. */
        openClaims: readonly SupplierClaim[];
      };
    };

export interface ReceivingSession {
  loadState: ReceivingLoadState;
  lines: ReceivingLineState[];
  /** The key of the row whose units show (`rowKeyOf`). */
  expandedRowKey: string | null;
  /** The key of the row a discrepancy is being added to (`rowKeyOf`). */
  discrepancyRowKey: string | null;
  goodsReceiptId: string | null;
  view: ReceivingView;
  /**
   * True when the review page shows: the view is `review` and the draft has been saved, after Review
   * & confirm GRN here or because the page opened with an open draft.
   */
  reviewShown: boolean;
  /**
   * The draft as the server last stored it: the read after the last save or confirm, or the
   * draft this page opened with. After a confirm whose read failed, the draft with what the confirm's
   * answer says. Null before a save and after a discard.
   */
  savedDraft: GoodsReceiptDetail | null;
  /** The instant of the last save that went through this session; null before one. */
  savedAt: string | null;
  /** True once the draft this page loaded was discarded here. */
  draftDiscarded: boolean;
  busy: boolean;
  actionError: string | null;
  /** The lines the last confirm was refused for because of short life; null for none. */
  shortLifeRefusal: ShortLifeRefusal | null;
  /** True once the goods receipt is confirmed, also while its number is not known. */
  confirmed: boolean;
  /** Null before the confirm, and after it when the receipt could not be read again. */
  confirmedNumber: string | null;
  discardOpen: boolean;
  discardReason: string;
  /**
   * The save was refused because another clerk's draft is open for this delivery. The server
   * refuses by message only, so the message is what tells this refusal apart.
   */
  draftAlreadyOpen: boolean;
  receiptPhotos: PhotoList;
  note: ReceiptNote;
  /** How many photos one new discrepancy may still take. */
  discrepancyPhotoLimit: number;
  packageIssues: DraftPackageIssues;
  setExpandedRowKey: (value: string | null | ((current: string | null) => string | null)) => void;
  setDiscrepancyRowKey: (value: string | null) => void;
  setDiscardOpen: (value: boolean) => void;
  setDiscardReason: (value: string) => void;
  updateLine: (next: ReceivingLineState) => void;
  addDiscrepancy: (rowKey: string, discrepancy: DiscrepancyDraft) => void;
  /** Takes one discrepancy off the line; its photos join the receipt's own. The next save stores it. */
  removeDiscrepancy: (rowKey: string, discrepancyIndex: number) => void;
  /** Changes one discrepancy's decision, kept with the draft at the next save. The decision a kind may not take is ignored. */
  setDisposition: (
    rowKey: string,
    discrepancyIndex: number,
    disposition: DiscrepancyDisposition,
  ) => void;
  /** Rewrites the decision of every shortage, so that the rest stays expected or the delivery is closed. */
  setConfirmMode: (mode: ConfirmMode) => void;
  saveDraft: () => Promise<string | null>;
  confirmReceipt: () => Promise<void>;
  readConfirmedNumberAgain: () => Promise<void>;
  /** Confirms again, accepting the lines `shortLifeRefusal` names and those accepted before them. */
  confirmShortLife: () => Promise<void>;
  discardDraft: () => Promise<void>;
  /** Saves the draft when something changed, then shows the review page. A refused save keeps the receiving page and says why. */
  openReview: () => Promise<void>;
  /** Back to the receiving page; the edits stay. */
  closeReview: () => void;
  /** Loads the page again, which opens the draft that is open now. */
  reload: () => void;
}

function useLoadedReceiving({
  api,
  expectedReceiptId,
  defaultLocationId,
  claimsApi,
}: ReceivingSessionArgs) {
  const load = useCallback(async () => {
    const expected = await api.expectedReceipt(expectedReceiptId);
    if (!expected) return null;
    const draft = expected.openGoodsReceiptId
      ? await api.goodsReceipt(expected.openGoodsReceiptId)
      : null;
    if (expected.openGoodsReceiptId && !draft) {
      throw new Error(`Open goods receipt ${expected.openGoodsReceiptId} was not found.`);
    }
    const orderedLines = [...expected.lines, ...(draft?.lines ?? [])];
    const orders = new Map<string, PurchaseOrderDetail>();
    for (const orderId of new Set(orderedLines.map((line) => line.purchaseOrder.id))) {
      const order = await api.purchaseOrder(orderId);
      if (order) orders.set(orderId, order);
    }
    const openClaims = claimsApi
      ? await readReplaceableClaims(claimsApi, expected.supplier.id)
      : [];
    return { expected, orders, draft, openClaims };
  }, [api, claimsApi, expectedReceiptId]);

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
        setLines(startingLines(value, defaultLocationId));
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

function draftWords(t: ReturnType<typeof useMessages>) {
  return {
    invalidQuantity: t('purchasing.receiving.invalidQuantity'),
    expiryBeforeManufacture: t('purchasing.receiving.expiryBeforeManufacture'),
    confirmUnanswered: t('purchasing.receiving.confirmUnanswered'),
    saveUnanswered: t('purchasing.receiving.saveUnanswered'),
    discardUnanswered: t('purchasing.receiving.discardUnanswered'),
    savedUnread: t('purchasing.receiving.savedUnread'),
    reasonsMissingText: (packages: string) => t('purchasing.packages.confirmRefused', { packages }),
  };
}

function draftHandlesFor(args: {
  api: PurchasingReceivingApi;
  loaded: {
    lines: ReceivingLineState[];
    setLines: (update: (current: ReceivingLineState[]) => ReceivingLineState[]) => void;
  };
  expected: ExpectedReceiptDetail;
  ui: ReturnType<typeof useReceivingUiState>;
  savedDraft: GoodsReceiptDetail | null;
  invalidQuantity: string;
  expiryBeforeManufacture: string;
  reasonsMissingText: (packageCodes: string) => string;
  confirmUnanswered: string;
  saveUnanswered: string;
  discardUnanswered: string;
  savedUnread: string;
  photos: PhotoList;
  note: ReceiptNote;
  closeReview: () => void;
}): DraftHandles {
  return {
    api: args.api,
    lines: args.loaded.lines,
    expected: args.expected,
    goodsReceiptId: args.ui.goodsReceiptId,
    version: args.ui.version,
    savedDraft: args.savedDraft,
    invalidQuantity: args.invalidQuantity,
    expiryBeforeManufacture: args.expiryBeforeManufacture,
    reasonsMissingText: args.reasonsMissingText,
    confirmUnanswered: args.confirmUnanswered,
    saveUnanswered: args.saveUnanswered,
    discardUnanswered: args.discardUnanswered,
    savedUnread: args.savedUnread,
    saveIntent: args.ui.saveIntent,
    photoFileIds: args.photos.fileIds,
    note: args.note,
    markPhotosSaved: args.photos.markSaved,
    setSavedAt: args.ui.setSavedAt,
    setSavedDraft: args.ui.setSavedDraft,
    setDraftDiscarded: (discarded) => {
      args.ui.setDraftDiscarded(discarded);
      if (discarded) args.closeReview();
    },
    setBusy: args.ui.setBusy,
    setActionError: args.ui.setActionError,
    setShortLifeRefusal: args.ui.setShortLifeRefusal,
    setGoodsReceiptId: args.ui.setGoodsReceiptId,
    setVersion: args.ui.setVersion,
    setLines: args.loaded.setLines,
    setConfirmedNumber: args.ui.setConfirmedNumber,
  };
}

interface ConfirmCommandArgs {
  loadState: ReceivingLoadState;
  draftHandles: (expected: ExpectedReceiptDetail) => DraftHandles;
  ui: ReturnType<typeof useReceivingUiState>;
  onConfirmed: (goodsReceiptId: string) => void;
}

/** The first confirm, and the one that accepts the lines it was refused for because of short life. */
function confirmCommands({ loadState, draftHandles, ui, onConfirmed }: ConfirmCommandArgs) {
  async function confirmAccepting(acceptedLineIds: readonly string[], confirmCommandId: string) {
    if (loadState.kind !== 'ready') return;
    await runConfirm({
      handles: draftHandles(loadState.value.expected),
      confirmCommandId,
      acceptedLineIds,
      confirmLock: ui.confirmLock,
      confirmedOnce: ui.confirmedOnce,
      onConfirmed,
      setConfirmedOnce: ui.setConfirmedOnce,
    });
  }
  return {
    confirmReceipt: () => confirmAccepting([], ui.confirmCommandId),
    readConfirmedNumberAgain: async () => {
      if (loadState.kind !== 'ready' || ui.busy) return;
      await runReadAgain(draftHandles(loadState.value.expected));
    },
    confirmShortLife: async () => {
      const { shortLifeRefusal, shortLifeIntent } = ui;
      if (shortLifeRefusal === null || ui.busy) return;
      const accepted = [
        ...shortLifeRefusal.acceptedLineIds,
        ...shortLifeRefusal.lines.map(({ lineId }) => lineId),
      ];
      await confirmAccepting(accepted, shortLifeIntent.commandIdFor(accepted.join()));
    },
  };
}

function sessionCommands(
  args: ConfirmCommandArgs & {
    loadError: string;
    issuesNotRead: string;
    readIssues: (goodsReceiptId: string) => Promise<boolean>;
    reload: () => void;
    setView: (view: ReceivingView) => void;
  },
) {
  async function saveWith(run: (handles: DraftHandles) => Promise<string | null>) {
    if (args.loadState.kind !== 'ready') {
      args.ui.setActionError(args.loadError);
      return null;
    }
    return run(args.draftHandles(args.loadState.value.expected));
  }
  return {
    reload: () => {
      args.ui.setActionError(null);
      args.ui.setShortLifeRefusal(null);
      args.ui.setSavedAt(null);
      args.ui.setSavedDraft(null);
      args.ui.setDraftDiscarded(false);
      args.reload();
    },
    saveDraft: () => saveWith(runSave),
    openReview: async () => {
      const goodsReceiptId = await saveWith(runSaveForReview);
      if (goodsReceiptId === null) return;
      // Another person can have flagged a package since the draft was read, without a new version.
      const isRead = await args.readIssues(goodsReceiptId);
      args.ui.setActionError(isRead ? null : args.issuesNotRead);
      if (!isRead) return;
      args.ui.setReviewOpened(true);
      args.setView('review');
    },
    closeReview: () => args.setView('work'),
    ...confirmCommands(args),
    discardDraft: async () => {
      if (args.loadState.kind !== 'ready') {
        args.ui.setDiscardOpen(false);
        return;
      }
      await runDiscard({
        handles: args.draftHandles(args.loadState.value.expected),
        discardReason: args.ui.discardReason,
        discardIntent: args.ui.discardIntent,
        setDiscardOpen: args.ui.setDiscardOpen,
      });
    },
  };
}

/** The page's own view, unless the host controls it; either way the host hears each change. */
function useReceivingViewState(
  ui: ReturnType<typeof useReceivingUiState>,
  loaded: { loadState: ReceivingLoadState; draft: GoodsReceiptDetail | null },
  host: { view?: ReceivingView; onViewChange?: (view: ReceivingView) => void },
) {
  const { setView: setOwnView } = ui;
  const setView = (next: ReceivingView) => {
    setOwnView(next);
    host.onViewChange?.(next);
  };
  const view = host.view ?? ui.view;
  const shown = useReviewState({
    ui,
    openedWith: loaded.draft,
    ready: loaded.loadState.kind === 'ready',
    view,
    leaveReview: () => setView('work'),
  });
  return { view, setView, ...shown };
}

/** The sentences the commands show when what they need was not read. */
function commandWords(t: ReturnType<typeof useMessages>) {
  return {
    loadError: t('purchasing.receiving.error'),
    issuesNotRead: t('purchasing.review.packageIssuesNotRead'),
  };
}

function discardDialogOf(ui: ReturnType<typeof useReceivingUiState>) {
  const { discardOpen, setDiscardOpen, discardReason, setDiscardReason } = ui;
  return { discardOpen, setDiscardOpen, discardReason, setDiscardReason };
}

interface ReceivingSessionArgs {
  api: PurchasingReceivingApi;
  /** Without it the page offers no earlier claims. */
  claimsApi?: Pick<SupplierClaimsApi, 'claims'>;
  expectedReceiptId: string;
  defaultLocationId: string;
  onConfirmed: (goodsReceiptId: string) => void;
  /** Controls the view from outside, such as the page's address; without it the screen keeps its own. */
  view?: ReceivingView;
  onViewChange?: (view: ReceivingView) => void;
}

export function useReceivingSession(args: ReceivingSessionArgs): ReceivingSession {
  const t = useMessages();
  const ui = useReceivingUiState();
  const loaded = useLoadedReceiving(args);
  const { view, setView, savedDraft, reviewShown } = useReceivingViewState(ui, loaded, args);
  const photos = useSessionPhotos({ api: args.api, loaded, ui, savedDraft });
  const note = useReceiptNote(loaded.draft);
  const commands = sessionCommands({
    loadState: loaded.loadState,
    draftHandles: (expected) =>
      draftHandlesFor({
        api: args.api,
        loaded,
        expected,
        ui,
        savedDraft,
        ...draftWords(t),
        photos: photos.receiptPhotos,
        note,
        closeReview: () => setView('work'),
      }),
    ui,
    onConfirmed: args.onConfirmed,
    ...commandWords(t),
    readIssues: issueReader({ api: args.api, openedWith: loaded.draft, ui }),
    reload: loaded.reload,
    setView,
  });
  return {
    loadState: loaded.loadState,
    lines: loaded.lines,
    expandedRowKey: ui.expandedRowKey,
    discrepancyRowKey: ui.discrepancyRowKey,
    goodsReceiptId: ui.goodsReceiptId,
    view,
    reviewShown,
    savedDraft,
    savedAt: ui.savedAt,
    draftDiscarded: ui.draftDiscarded,
    busy: ui.busy,
    actionError: ui.actionError,
    shortLifeRefusal: ui.shortLifeRefusal,
    confirmed: savedDraft?.status === 'confirmed',
    confirmedNumber: ui.confirmedNumber,
    ...discardDialogOf(ui),
    draftAlreadyOpen: ui.actionError === purchasingCommandErrors.draftAlreadyOpen.message,
    ...photos,
    note,
    setExpandedRowKey: ui.setExpandedRowKey,
    setDiscrepancyRowKey: ui.setDiscrepancyRowKey,
    ...lineEditors(loaded.lines, loaded.setLines, { ...ui, ...photos }),
    ...commands,
  };
}
