import {
  packageWeightErrors,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type GoodsReceiptResult,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { newCommandId, type useIntentCommandId } from '@loomtiq/ui/form';
import {
  CommandNotJudgedError,
  isAlreadySaved,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';
import { isBeyondTolerance } from './package-weight-row';
import type { PurchasingReceivingApi, PurchasingWriteResult } from './purchasing-read-api';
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
  /** Says that the answer to a confirm was lost, and that it can be sent again. */
  confirmUnanswered: string;
  /** Says that the answer to a save was lost, and that it can be sent again. */
  saveUnanswered: string;
  /** Says that the answer to a discard was lost, and that it can be sent again. */
  discardUnanswered: string;
  /** Says that a save went through and that the draft could not be read after it. */
  savedUnread: string;
  /** Keeps the command id of a save until the server judges it. */
  saveIntent: ReturnType<typeof useIntentCommandId>;
  photoFileIds: string[];
  note: ReceiptNote;
  markPhotosSaved: (fileIds: readonly string[]) => void;
  /** Called with the instant of each save that went through, and with null when the draft is discarded. */
  setSavedAt: (instant: string | null) => void;
  /**
   * Called with each draft read after a save or a confirm, and with null when the draft is discarded.
   * After a confirm whose read failed: the draft with what the confirm's answer says.
   */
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

/** Puts the draft on the page as the server stored it. */
function showStoredDraft(handles: DraftHandles, draft: GoodsReceiptDetail): void {
  handles.setSavedDraft(draft);
  handles.setGoodsReceiptId(draft.id);
  handles.setVersion(draft.version);
  handles.setLines((current) => applyDraft(current, draft));
  handles.note.setText(draft.note ?? '');
  handles.markPhotosSaved(draft.photoFileIds);
  if (draft.status === 'confirmed' && draft.number) {
    handles.setConfirmedNumber(draft.number);
  }
}

async function reloadDraft(handles: DraftHandles, id: string): Promise<GoodsReceiptDetail | null> {
  const draft = await handles.api.goodsReceipt(id);
  if (draft !== null) showStoredDraft(handles, draft);
  return draft;
}

/** The save of what the screen holds. The same content keeps its command id until it is judged. */
function draftCommandOf(handles: DraftHandles) {
  const command = buildDraftCommand({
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
  if ('error' in command) return command;
  // Without the id made above: it is new each time, so no repeated save would match.
  const content = JSON.stringify({ ...command, commandId: null });
  return { ...command, commandId: handles.saveIntent.commandIdFor(content) };
}

/** Why the server refused: it puts the reason in the first field row and keeps one generic message for the request. */
function refusalReason(failure: WriteFailureBody): string {
  return failure.fields?.[0]?.message ?? failure.message;
}

/** The server's own words when it turned the command away or had saved it already, else `unknownText`. */
function unansweredText(error: unknown, unknownText: string): string {
  return error instanceof CommandNotJudgedError && error.outcome !== 'unknown'
    ? error.message
    : unknownText;
}

/** The answer to the save; null, with the reason shown, when it was refused or not judged. */
async function sendSave(
  handles: DraftHandles,
  command: SaveGoodsReceiptDraftInput,
): Promise<GoodsReceiptResult | null> {
  let answer: PurchasingWriteResult;
  try {
    answer = await handles.api.saveGoodsReceiptDraft(command);
  } catch (error) {
    // That id is used up: sending it again would only give the same answer.
    if (isAlreadySaved(error)) handles.saveIntent.finish();
    handles.setActionError(unansweredText(error, handles.saveUnanswered));
    return null;
  }
  handles.saveIntent.finish();
  if (answer.ok) return answer.receipt;
  handles.setActionError(refusalReason(answer.failure));
  return null;
}

/**
 * Saves what the screen holds and reads the stored draft; null, with the reason shown, when either
 * fails. `version` is the one this save made: somebody may have saved the draft again since.
 */
async function saveAndRead(
  handles: DraftHandles,
  command: SaveGoodsReceiptDraftInput,
): Promise<{ stored: GoodsReceiptDetail; version: number } | null> {
  const receipt = await sendSave(handles, command);
  if (receipt === null) return null;
  const { goodsReceiptId, version } = receipt;
  handles.setSavedAt(new Date().toISOString());
  // Known without the read, so that the next save changes this draft.
  handles.setGoodsReceiptId(goodsReceiptId);
  handles.setVersion(version);
  const stored = await handles.api.goodsReceipt(goodsReceiptId).catch(() => null);
  if (stored === null) {
    handles.setActionError(handles.savedUnread);
    return null;
  }
  return { stored, version };
}

/** The saved draft's id; null, with the reason shown, when it was not saved or not read after the save. */
export async function saveDraft(handles: DraftHandles): Promise<string | null> {
  const command = draftCommandOf(handles);
  if ('error' in command) {
    handles.setActionError(command.error);
    return null;
  }
  handles.setBusy(true);
  handles.setActionError(null);
  try {
    const saved = await saveAndRead(handles, command);
    if (saved === null) return null;
    showStoredDraft(handles, saved.stored);
    return saved.stored.id;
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
  const { savedDraft, version } = handles;
  // A later save that could not be read again: what the server holds is not on the page.
  if (savedDraft !== null && savedDraft.version !== version) return true;
  return hasUnsavedChanges({
    lines: handles.lines,
    photoFileIds: handles.photoFileIds,
    noteText: handles.note.text,
    saved: savedDraft,
  });
}

/**
 * The saved draft's id. Nothing is sent when the screen holds no unsaved change, so that opening or
 * confirming a draft does not make the person the one who last saved it.
 */
async function saveDraftIfChanged(handles: DraftHandles): Promise<string | null> {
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

/** The stored draft to confirm after saving what the screen holds; null, with the reason shown, when it cannot be. */
async function saveForConfirm(
  handles: DraftHandles,
  command: SaveGoodsReceiptDraftInput,
): Promise<GoodsReceiptDetail | null> {
  const saved = await saveAndRead(handles, command);
  // The version of this save, so that a change somebody made since is refused and not confirmed.
  return saved === null ? null : { ...saved.stored, version: saved.version };
}

/** The saved draft as it is, or the draft after a save when the screen holds unsaved changes. */
async function draftToConfirm(
  handles: DraftHandles,
  command: SaveGoodsReceiptDraftInput,
): Promise<GoodsReceiptDetail | null> {
  const { savedDraft } = handles;
  const unsaved = unsavedOn(handles);
  return unsaved || savedDraft === null ? saveForConfirm(handles, command) : savedDraft;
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

/** Reads the confirmed receipt once more, for the number that a failed read left out. */
export async function readConfirmedNumberAgain(handles: DraftHandles): Promise<void> {
  if (handles.goodsReceiptId === null) return;
  handles.setBusy(true);
  // A failed read leaves the page as it is, with its way to try again.
  await reloadDraft(handles, handles.goodsReceiptId).catch(() => null);
  handles.setBusy(false);
}

interface ConfirmArgs {
  handles: DraftHandles;
  confirmCommandId: string;
  /** The lines a person accepts although their lot has little life left; none on the first confirm. */
  acceptedLineIds: readonly string[];
  confirmLock: { current: boolean };
  confirmedOnce: boolean;
  onConfirmed: (goodsReceiptId: string) => void;
  setConfirmedOnce: (value: boolean) => void;
}

/** Shows the receipt as confirmed, and tells the host. */
function settleConfirmed(args: ConfirmArgs, receipt: GoodsReceiptDetail): void {
  showStoredDraft(args.handles, receipt);
  args.handles.setShortLifeRefusal(null);
  args.setConfirmedOnce(true);
  args.onConfirmed(receipt.id);
}

/**
 * Settles the page when the server holds the receipt as confirmed although this press was not
 * answered so, such as after an earlier confirm whose answer was lost. False when it does not, or
 * when it could not be read.
 */
async function settleIfStoredAsConfirmed(
  args: ConfirmArgs,
  goodsReceiptId: string,
): Promise<boolean> {
  const stored = await args.handles.api.goodsReceipt(goodsReceiptId).catch(() => null);
  if (stored?.status !== 'confirmed') return false;
  settleConfirmed(args, stored);
  return true;
}

/** Confirms the stored draft and shows the outcome. True when the receipt is confirmed. */
async function confirmDraft(args: ConfirmArgs, draft: GoodsReceiptDetail): Promise<boolean> {
  const { handles, acceptedLineIds } = args;
  let answer: PurchasingWriteResult;
  try {
    answer = await handles.api.confirmGoodsReceipt({
      commandId: args.confirmCommandId,
      businessDate: draft.businessDate,
      goodsReceiptId: draft.id,
      expectedVersion: draft.version,
      ...(acceptedLineIds.length === 0 ? {} : { shortLifeConfirmedLineIds: [...acceptedLineIds] }),
    });
  } catch (error) {
    if (await settleIfStoredAsConfirmed(args, draft.id)) return true;
    // The same button then finds nothing to save, and sends this same command again.
    showStoredDraft(handles, draft);
    handles.setActionError(unansweredText(error, handles.confirmUnanswered));
    return false;
  }
  if (!answer.ok) {
    if (await settleIfStoredAsConfirmed(args, draft.id)) return true;
    const confirm = { goodsReceiptId: draft.id, acceptedLineIds };
    await showConfirmRefusal(handles, confirm, answer.failure);
    return false;
  }
  const { status, version, movementId } = answer.receipt;
  const isSettled = await settleIfStoredAsConfirmed(args, draft.id);
  // What the answer says is known without the read; only the number is not.
  if (!isSettled) settleConfirmed(args, { ...draft, status, version, movementId });
  return true;
}

export async function confirmReceipt(args: ConfirmArgs): Promise<void> {
  const { handles, confirmLock } = args;
  if (confirmLock.current || args.confirmedOnce) return;
  const command = draftCommandOf(handles);
  if ('error' in command) {
    handles.setActionError(command.error);
    return;
  }
  confirmLock.current = true;
  handles.setBusy(true);
  handles.setActionError(null);
  let confirmed = false;
  try {
    const draft = await draftToConfirm(handles, command);
    if (draft !== null) {
      confirmed = await confirmDraft(args, draft);
    } else if (handles.goodsReceiptId !== null) {
      // An edit after a lost answer is refused, because that confirm went through. The refusal stays.
      confirmed = await settleIfStoredAsConfirmed(args, handles.goodsReceiptId);
    }
  } finally {
    handles.setBusy(false);
    confirmLock.current = confirmed;
  }
}

interface DiscardArgs {
  handles: DraftHandles;
  discardReason: string;
  /** Keeps the command id of a discard until the server judges it. */
  discardIntent: ReturnType<typeof useIntentCommandId>;
  setDiscardOpen: (open: boolean) => void;
}

function settleDiscarded(handles: DraftHandles, version: number): void {
  handles.setVersion(version);
  handles.setSavedAt(null);
  handles.setSavedDraft(null);
  handles.setShortLifeRefusal(null);
  handles.setDraftDiscarded(true);
}

/** The answer to the discard; null, with the reason shown, when it was refused or not judged. */
async function sendDiscard(
  args: DiscardArgs,
  draft: { goodsReceiptId: string; expectedVersion: number },
): Promise<GoodsReceiptResult | null> {
  const { handles, discardIntent } = args;
  const content = { ...draft, reason: args.discardReason };
  let answer: PurchasingWriteResult;
  try {
    answer = await handles.api.discardGoodsReceiptDraft({
      ...content,
      commandId: discardIntent.commandIdFor(JSON.stringify(content)),
    });
  } catch (error) {
    // That id is used up: sending it again would only give the same answer.
    if (isAlreadySaved(error)) discardIntent.finish();
    handles.setActionError(unansweredText(error, handles.discardUnanswered));
    return null;
  }
  discardIntent.finish();
  if (answer.ok) return answer.receipt;
  handles.setActionError(refusalReason(answer.failure));
  return null;
}

export async function discardDraft(args: DiscardArgs): Promise<void> {
  const { handles } = args;
  const { goodsReceiptId, version } = handles;
  if (!goodsReceiptId || version === null) {
    args.setDiscardOpen(false);
    return;
  }
  handles.setBusy(true);
  handles.setActionError(null);
  try {
    const receipt = await sendDiscard(args, { goodsReceiptId, expectedVersion: version });
    if (receipt !== null) {
      settleDiscarded(handles, receipt.version);
      return;
    }
    // This discard, or an earlier one whose answer was lost, may have gone through all the same.
    const stored = await handles.api.goodsReceipt(goodsReceiptId).catch(() => null);
    if (stored?.status !== 'discarded') return;
    handles.setActionError(null);
    settleDiscarded(handles, stored.version);
  } finally {
    handles.setBusy(false);
    args.setDiscardOpen(false);
  }
}
