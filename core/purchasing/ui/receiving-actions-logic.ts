import {
  packageWeightErrors,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import { isBeyondTolerance } from './package-weight-row';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import type { ReceiptNote } from './receipt-note';
import { applyDraft, buildDraftCommand, hasUnsavedChanges } from './receiving-draft';
import type { ReceivingLineState } from './receiving-line';
import { shortLifeRefusalOf, type ShortLifeRefusal } from './short-life-refusal';

export interface DraftHandles {
  api: PurchasingReceivingApi;
  lines: ReceivingLineState[];
  expected: ExpectedReceiptDetail;
  goodsReceiptId: string | null;
  version: number | null;
  /** The draft as the server last stored it, which the lines are compared with; null before a save. */
  savedDraft: GoodsReceiptDetail | null;
  invalidQuantity: string;
  expiryBeforeManufacture: string;
  /** The plain words for a confirm refused for missing weight reasons, naming the packages. */
  reasonsMissingText: (packageCodes: string) => string;
  photoFileIds: string[];
  note: ReceiptNote;
  markPhotosSaved: (fileIds: readonly string[]) => void;
  /** Called with the instant of each save that went through, and with null when the draft is discarded. */
  setSavedAt: (instant: string | null) => void;
  /** Called with each draft read after a save or a refused confirm, and with null when the draft is discarded. */
  setSavedDraft: (draft: GoodsReceiptDetail | null) => void;
  setDraftDiscarded: (discarded: boolean) => void;
  setBusy: (busy: boolean) => void;
  setActionError: (message: string | null) => void;
  /** Called with the lines a confirm was refused for because of short life, and with null once that is settled. */
  setShortLifeRefusal: (refusal: ShortLifeRefusal | null) => void;
  setGoodsReceiptId: (id: string | null) => void;
  setVersion: (version: number | null) => void;
  setLines: (update: (current: ReceivingLineState[]) => ReceivingLineState[]) => void;
  setConfirmedNumber: (number: string | null) => void;
}

async function reloadDraft(handles: DraftHandles, id: string) {
  const draft = await handles.api.goodsReceipt(id);
  if (!draft) return draft;
  handles.setSavedDraft(draft);
  handles.setGoodsReceiptId(draft.id);
  handles.setVersion(draft.version);
  handles.setLines((current) => applyDraft(current, draft));
  handles.note.setText(draft.note ?? '');
  handles.markPhotosSaved(draft.photoFileIds);
  if (draft.status === 'confirmed' && draft.number) {
    handles.setConfirmedNumber(draft.number);
  }
  return draft;
}

function draftCommandOf(handles: DraftHandles) {
  return buildDraftCommand({
    lines: handles.lines,
    expected: handles.expected,
    goodsReceiptId: handles.goodsReceiptId,
    version: handles.version,
    commandId: newCommandId(),
    invalidQuantity: handles.invalidQuantity,
    expiryBeforeManufacture: handles.expiryBeforeManufacture,
    photoFileIds: handles.photoFileIds,
    note: handles.note,
  });
}

/** Why the server refused: it puts the reason in the first field row and keeps one generic message for the request. */
function refusalReason(failure: WriteFailureBody): string {
  return failure.fields?.[0]?.message ?? failure.message;
}

/** The saved draft's id, or null when the save did not happen. */
export async function saveDraft(handles: DraftHandles): Promise<string | null> {
  const command = draftCommandOf(handles);
  if ('error' in command) {
    handles.setActionError(command.error);
    return null;
  }
  handles.setBusy(true);
  handles.setActionError(null);
  try {
    const result = await handles.api.saveGoodsReceiptDraft(command);
    if (!result.ok) {
      handles.setActionError(refusalReason(result.failure));
      return null;
    }
    handles.setSavedAt(new Date().toISOString());
    await reloadDraft(handles, result.receipt.goodsReceiptId);
    return result.receipt.goodsReceiptId;
  } finally {
    // Only now: what is typed before the stored draft is read would be overwritten by it.
    handles.setBusy(false);
  }
}

/** The refusal in plain words. A missing weight reason names the packages that still need one. */
async function confirmRefusalText(
  handles: DraftHandles,
  goodsReceiptId: string,
  failure: WriteFailureBody,
): Promise<string> {
  const reason = refusalReason(failure);
  if (failure.code !== packageWeightErrors.reasonMissing.code) return reason;
  // A failed read leaves the contract's own message, which still says what is wrong.
  const packages = await handles.api.receivedPackages(goodsReceiptId).catch(() => null);
  const codes = (packages?.rows ?? [])
    .filter((row) => isBeyondTolerance(row) && row.weighing?.reason === null)
    .map((row) => row.packageCode);
  return codes.length === 0 ? reason : handles.reasonsMissingText(codes.join(', '));
}

function unsavedOn(handles: DraftHandles): boolean {
  return hasUnsavedChanges({
    lines: handles.lines,
    photoFileIds: handles.photoFileIds,
    noteText: handles.note.text,
    saved: handles.savedDraft,
  });
}

/**
 * The saved draft's id. Nothing is sent when the screen holds no unsaved change, so that opening or
 * confirming a draft does not make the person the one who last saved it.
 */
export async function saveDraftIfChanged(handles: DraftHandles): Promise<string | null> {
  const { savedDraft } = handles;
  const unsaved = unsavedOn(handles);
  if (!unsaved && savedDraft !== null) return savedDraft.id;
  return saveDraft(handles);
}

/**
 * As `saveDraftIfChanged`, but a note that cannot be saved does not keep the clerk from the review:
 * its field is only there.
 */
export async function saveDraftForReview(handles: DraftHandles): Promise<string | null> {
  const { savedDraft, note } = handles;
  if (note.error !== null && savedDraft !== null) return savedDraft.id;
  return saveDraftIfChanged(handles);
}

interface ReceiptToConfirm {
  goodsReceiptId: string;
  version: number;
  businessDate: string;
}

/** The receipt to confirm after saving what the screen holds; null, with the reason shown, when it was not saved. */
async function saveForConfirm(
  handles: DraftHandles,
  command: SaveGoodsReceiptDraftInput,
): Promise<ReceiptToConfirm | null> {
  const saved = await handles.api.saveGoodsReceiptDraft(command);
  if (!saved.ok) {
    handles.setActionError(refusalReason(saved.failure));
    return null;
  }
  handles.setSavedAt(new Date().toISOString());
  handles.setGoodsReceiptId(saved.receipt.goodsReceiptId);
  handles.setVersion(saved.receipt.version);
  const stored = await handles.api.goodsReceipt(saved.receipt.goodsReceiptId);
  if (!stored) {
    throw new Error(
      `Goods receipt ${saved.receipt.goodsReceiptId} was not found after it was saved.`,
    );
  }
  return {
    goodsReceiptId: saved.receipt.goodsReceiptId,
    version: saved.receipt.version,
    businessDate: stored.businessDate,
  };
}

/** The saved draft as it is, or the draft after a save when the screen holds unsaved changes. */
async function receiptToConfirm(
  handles: DraftHandles,
  command: SaveGoodsReceiptDraftInput,
): Promise<ReceiptToConfirm | null> {
  const { savedDraft } = handles;
  const unsaved = unsavedOn(handles);
  if (unsaved || savedDraft === null) return saveForConfirm(handles, command);
  return {
    goodsReceiptId: savedDraft.id,
    version: savedDraft.version,
    businessDate: savedDraft.businessDate,
  };
}

/** Shows why the confirm was refused, on the draft as the server holds it now. */
async function showConfirmRefusal(
  handles: DraftHandles,
  confirm: { goodsReceiptId: string; acceptedLineIds: readonly string[] },
  failure: WriteFailureBody,
): Promise<void> {
  const text = await confirmRefusalText(handles, confirm.goodsReceiptId, failure);
  let shortLifeRefusal: ShortLifeRefusal | null = null;
  try {
    const draft = await reloadDraft(handles, confirm.goodsReceiptId);
    shortLifeRefusal =
      draft === null ? null : shortLifeRefusalOf(failure, draft.lines, confirm.acceptedLineIds);
  } finally {
    // A failed read still leaves the reason on the page.
    handles.setShortLifeRefusal(shortLifeRefusal);
    if (shortLifeRefusal === null) handles.setActionError(text);
  }
}

export async function confirmReceipt(args: {
  handles: DraftHandles;
  confirmCommandId: string;
  /** The lines a person accepts although their lot has little life left; none on the first confirm. */
  acceptedLineIds: readonly string[];
  confirmLock: { current: boolean };
  confirmedOnce: boolean;
  onConfirmed: (goodsReceiptId: string) => void;
  setConfirmedOnce: (value: boolean) => void;
}): Promise<void> {
  const { handles, confirmLock, acceptedLineIds } = args;
  if (confirmLock.current || args.confirmedOnce) return;
  confirmLock.current = true;
  const command = draftCommandOf(handles);
  if ('error' in command) {
    handles.setActionError(command.error);
    confirmLock.current = false;
    return;
  }
  handles.setBusy(true);
  handles.setActionError(null);
  let target: ReceiptToConfirm | null;
  try {
    target = await receiptToConfirm(handles, command);
  } catch (error) {
    handles.setBusy(false);
    confirmLock.current = false;
    throw error;
  }
  if (!target) {
    handles.setBusy(false);
    confirmLock.current = false;
    return;
  }
  const confirmResult = await handles.api.confirmGoodsReceipt({
    commandId: args.confirmCommandId,
    businessDate: target.businessDate,
    goodsReceiptId: target.goodsReceiptId,
    expectedVersion: target.version,
    ...(acceptedLineIds.length === 0 ? {} : { shortLifeConfirmedLineIds: [...acceptedLineIds] }),
  });
  if (!confirmResult.ok) {
    const { goodsReceiptId } = target;
    try {
      await showConfirmRefusal(handles, { goodsReceiptId, acceptedLineIds }, confirmResult.failure);
    } finally {
      handles.setBusy(false);
      confirmLock.current = false;
    }
    return;
  }
  handles.setShortLifeRefusal(null);
  const confirmed = await reloadDraft(handles, confirmResult.receipt.goodsReceiptId);
  handles.setBusy(false);
  if (confirmed?.number) handles.setConfirmedNumber(confirmed.number);
  args.setConfirmedOnce(true);
  args.onConfirmed(confirmResult.receipt.goodsReceiptId);
}

export async function discardDraft(args: {
  handles: DraftHandles;
  discardReason: string;
  setDiscardOpen: (open: boolean) => void;
}): Promise<void> {
  const { handles } = args;
  if (!handles.goodsReceiptId || handles.version === null) {
    args.setDiscardOpen(false);
    return;
  }
  handles.setBusy(true);
  handles.setActionError(null);
  const result = await handles.api.discardGoodsReceiptDraft({
    commandId: newCommandId(),
    goodsReceiptId: handles.goodsReceiptId,
    expectedVersion: handles.version,
    reason: args.discardReason,
  });
  handles.setBusy(false);
  args.setDiscardOpen(false);
  if (!result.ok) {
    handles.setActionError(result.failure.message);
    return;
  }
  handles.setVersion(result.receipt.version);
  handles.setSavedAt(null);
  handles.setSavedDraft(null);
  handles.setShortLifeRefusal(null);
  handles.setDraftDiscarded(true);
}
