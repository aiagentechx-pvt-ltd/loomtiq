import { useCallback, useEffect, useState } from 'react';
import {
  packageIssueLimits,
  purchasingCommandErrors,
  purchasingLimits,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type PackageIssue,
  type PurchaseOrderDetail,
} from '@loomtiq/contracts';
import { useMessages } from '@loomtiq/ui/shell';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import {
  confirmReceipt as runConfirm,
  discardDraft as runDiscard,
  saveDraft as runSave,
  saveDraftForReview as runSaveForReview,
  type DraftHandles,
} from './receiving-actions-logic';
import { usePhotoList, type PhotoList } from './photo-picker';
import { useReceiptNote, type ReceiptNote } from './receipt-note';
import { applyDraft, discrepancyPhotoCount, linesFromExpected } from './receiving-draft';
import { lineEditors } from './receiving-line-editors';
import type { ReceivingLineState } from './receiving-line';
import type { DraftPackageIssues } from './use-flag-package-issue';
import type { ShortLifeRefusal } from './short-life-refusal';
import { useReceivingUiState, type ReceivingView } from './receiving-ui-state';
import { useReviewState } from './receiving-view-effects';
import type { DiscrepancyDisposition } from './review-decision-rows';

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
  view: ReceivingView;
  /**
   * True when the review page shows: the view is `review` and the draft has been saved, after Review
   * & confirm GRN here or because the page opened with an open draft.
   */
  reviewShown: boolean;
  /**
   * The draft as the server last stored it: the read after the last save or refused confirm, or the
   * draft this page opened with. Null before a save and after a discard.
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
  setExpandedLine: (value: string | null | ((current: string | null) => string | null)) => void;
  setDiscrepancyLineId: (value: string | null) => void;
  setDiscardOpen: (value: boolean) => void;
  setDiscardReason: (value: string) => void;
  updateLine: (next: ReceivingLineState) => void;
  addDiscrepancy: (lineId: string, discrepancy: DiscrepancyDraft) => void;
  /** Changes one discrepancy's decision, kept with the draft at the next save. The decision a kind may not take is ignored. */
  setDisposition: (
    lineId: string,
    discrepancyIndex: number,
    disposition: DiscrepancyDisposition,
  ) => void;
  saveDraft: () => Promise<string | null>;
  confirmReceipt: () => Promise<void>;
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

const noIssues: readonly PackageIssue[] = [];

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

function draftWords(t: ReturnType<typeof useMessages>) {
  return {
    invalidQuantity: t('purchasing.receiving.invalidQuantity'),
    expiryBeforeManufacture: t('purchasing.receiving.expiryBeforeManufacture'),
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
      if ((await saveWith(runSaveForReview)) === null) return;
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
        setDiscardOpen: args.ui.setDiscardOpen,
      });
    },
  };
}

/** Carries the open draft's id, version and photos into the session when a load brings one. `useReceiptNote` takes its note. */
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

/** Reads the draft's package issues again. The rest of the saved draft stays: a flag changes none of it. */
async function rereadIssues(args: {
  api: PurchasingReceivingApi;
  openedWith: GoodsReceiptDetail | null;
  ui: ReturnType<typeof useReceivingUiState>;
}): Promise<boolean> {
  const { api, openedWith, ui } = args;
  if (ui.goodsReceiptId === null) return false;
  const read = await api.goodsReceipt(ui.goodsReceiptId).catch(() => null);
  if (read === null) return false;
  const { packageIssues } = read;
  // The session holds the draft once it saved it; before that it is the one the page opened with.
  ui.setSavedDraft((current) => ({ ...(current ?? openedWith ?? read), packageIssues }));
  return true;
}

/** The receipt's photo list, and how many photos one more discrepancy or package issue may still take. */
function useSessionPhotos(args: {
  api: PurchasingReceivingApi;
  loaded: { lines: ReceivingLineState[]; draft: GoodsReceiptDetail | null };
  ui: ReturnType<typeof useReceivingUiState>;
  savedDraft: GoodsReceiptDetail | null;
}): Pick<ReceivingSession, 'receiptPhotos' | 'discrepancyPhotoLimit' | 'packageIssues'> {
  const { api, loaded, ui, savedDraft } = args;
  const stored = savedDraft?.packageIssues ?? noIssues;
  const issuePhotoCount = stored.reduce((count, issue) => count + issue.photoFileIds.length, 0);
  const discrepancyPhotos = discrepancyPhotoCount(loaded.lines);
  const receiptPhotoLimit =
    purchasingLimits.photosPerReceiptMax - discrepancyPhotos - issuePhotoCount;
  const receiptPhotos = usePhotoList((file) => api.uploadPhoto(file), receiptPhotoLimit);
  useAdoptOpenDraft(loaded.draft, ui, receiptPhotos);
  const photosLeft = receiptPhotoLimit - receiptPhotos.photos.length;
  return {
    receiptPhotos,
    discrepancyPhotoLimit: Math.min(purchasingLimits.photosPerDiscrepancyMax, photosLeft),
    packageIssues: {
      stored,
      photoLimit: Math.min(packageIssueLimits.photosPerIssueMax, photosLeft),
      reread: () => rereadIssues({ api, openedWith: loaded.draft, ui }),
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

function discardDialogOf(ui: ReturnType<typeof useReceivingUiState>) {
  const { discardOpen, setDiscardOpen, discardReason, setDiscardReason } = ui;
  return { discardOpen, setDiscardOpen, discardReason, setDiscardReason };
}

export function useReceivingSession(args: {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  defaultLocationId: string;
  onConfirmed: (goodsReceiptId: string) => void;
  /** Controls the view from outside, such as the page's address; without it the screen keeps its own. */
  view?: ReceivingView;
  onViewChange?: (view: ReceivingView) => void;
}): ReceivingSession {
  const t = useMessages();
  const ui = useReceivingUiState();
  const loaded = useLoadedReceiving(args.api, args.expectedReceiptId, args.defaultLocationId);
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
    loadError: t('purchasing.receiving.error'),
    reload: loaded.reload,
    setView,
  });
  return {
    loadState: loaded.loadState,
    lines: loaded.lines,
    expandedLine: ui.expandedLine,
    discrepancyLineId: ui.discrepancyLineId,
    goodsReceiptId: ui.goodsReceiptId,
    view,
    reviewShown,
    savedDraft,
    savedAt: ui.savedAt,
    draftDiscarded: ui.draftDiscarded,
    busy: ui.busy,
    actionError: ui.actionError,
    shortLifeRefusal: ui.shortLifeRefusal,
    confirmedNumber: ui.confirmedNumber,
    ...discardDialogOf(ui),
    draftAlreadyOpen: ui.actionError === purchasingCommandErrors.draftAlreadyOpen.message,
    ...photos,
    note,
    setExpandedLine: ui.setExpandedLine,
    setDiscrepancyLineId: ui.setDiscrepancyLineId,
    ...lineEditors(loaded.lines, loaded.setLines, ui),
    ...commands,
  };
}
