import { useEffect, useRef, useState } from 'react';
import {
  closePalletResultSchema,
  receivedUnitErrors,
  receivedUnitPaths,
  receivedUnitResultSchema,
  type ClosePalletInput,
  type ClosePalletResult,
  type ReceivedUnitResult,
  type RecordReceivedUnitInput,
} from '@loomtiq/contracts';
import { FieldApiError, type FieldApi } from '@loomtiq/mobile-kit';
import { scanRefused } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import type { Judgement } from './use-unloading-action';
import {
  sendFailureWith,
  wordsNotice,
  type Notice,
  type SendFailure,
  type SendWords,
} from '../commands/send-failure';

/** The words for a failed recording that the server does not explain itself. */
export const RECORDING_WORDS: SendWords = {
  forbidden: 'floor.receive.record.forbidden',
  signedOut: 'floor.receive.action.signedOut',
  unknown: 'floor.receive.record.unknown',
};

const RECEIPT_ID = '{goodsReceiptId}';
/** The server's codes for a pallet that takes no more units: it is put down. */
const PALLET_GONE: ReadonlySet<string> = new Set([
  receivedUnitErrors.palletClosed.code,
  receivedUnitErrors.palletAlreadyClosed.code,
]);

/** A command of the receiving scans: the body is made once per intent and sent as it is, again and again, until the server judges it. */
export type ScanSend =
  | { kind: 'record'; command: RecordReceivedUnitInput }
  | { kind: 'close'; command: ClosePalletInput };

/** What is to be sent, or why it cannot be. */
export type PreparedScan = ScanSend | { notice: Notice };

/**
 * The scan sends whose outcome is not known, by goods receipt. The screen keeps them while it is
 * open: the same body, with the same `commandId`, is the only thing that may be sent for that
 * receipt until the server answers (rule 11).
 */
export type UnansweredScans = Map<string, ScanSend>;

export interface ScanSendEffects {
  recorded: (result: ReceivedUnitResult) => void;
  closed: (result: ClosePalletResult) => void;
  /** The server's answer says that the pallet in hand is closed. */
  palletWasClosed: () => void;
  /** The server answered, either way: the receipt, its units and its pallets are read again. */
  judged: (judgement: Judgement) => void;
  /** The send ended, however it ended: a notice about a scan refused meanwhile is out of date. */
  settled: () => void;
}

const pathOf = (template: string, goodsReceiptId: string) =>
  template.replace(RECEIPT_ID, goodsReceiptId);

/** Whether the server refused because the pallet takes no more units. */
export const isPalletGone = (error: unknown): boolean =>
  error instanceof FieldApiError && PALLET_GONE.has(error.code ?? '');

/** Sends the record of one received unit as it is. */
export function recordUnit(
  api: FieldApi,
  command: RecordReceivedUnitInput,
): Promise<ReceivedUnitResult> {
  const path = pathOf(receivedUnitPaths.receivedUnits, command.goodsReceiptId);
  return api.send(path, command, receivedUnitResultSchema);
}

/** Sends the command as it is and hands its result on. */
async function sendCommand(api: FieldApi, attempt: ScanSend, effects: ScanSendEffects) {
  const { goodsReceiptId } = attempt.command;
  if (attempt.kind === 'record') {
    effects.recorded(await recordUnit(api, attempt.command));
    return;
  }
  const path = pathOf(receivedUnitPaths.closePallet, goodsReceiptId);
  effects.closed(await api.send(path, attempt.command, closePalletResultSchema));
}

interface Judging {
  goodsReceiptId: string;
  unanswered: UnansweredScans;
  effects: ScanSendEffects;
}

/**
 * What a failed send means. A refusal, or an earlier send that was saved, frees the scan. When the
 * outcome is not known, the scan keeps its body for the retry.
 */
function judgeFailure(error: unknown, attempt: ScanSend, judging: Judging): SendFailure {
  const { goodsReceiptId, unanswered, effects } = judging;
  const failure = sendFailureWith(error, RECORDING_WORDS);
  if (failure.outcome === 'refused') {
    unanswered.delete(goodsReceiptId);
    if (isPalletGone(error)) effects.palletWasClosed();
    effects.judged('refused');
  }
  if (failure.outcome === 'alreadySaved') {
    unanswered.delete(goodsReceiptId);
    if (attempt.kind === 'close') effects.palletWasClosed();
    effects.judged('applied');
  }
  if (failure.outcome === 'unknown') unanswered.set(goodsReceiptId, attempt);
  return failure;
}

/**
 * Records a unit on a pallet and closes a pallet, one send at a time. A send whose outcome is not
 * known keeps its body and id; a 401 or 403 on a retry does not free it.
 */
export function useScanSends(
  goodsReceiptId: string,
  unanswered: UnansweredScans,
  effects: ScanSendEffects,
) {
  const api = useFieldApi();
  const sendingNow = useRef(false);
  const here = useRef(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    unanswered.has(goodsReceiptId) ? wordsNotice(RECORDING_WORDS.unknown) : undefined,
  );
  useEffect(
    () => () => {
      here.current = false;
    },
    [],
  );

  const refuse = (reason: Notice) => {
    if (!here.current) return;
    scanRefused();
    setNotice(reason);
  };

  const post = async (attempt: ScanSend) => {
    try {
      await sendCommand(api, attempt, effects);
      unanswered.delete(goodsReceiptId);
      effects.judged('applied');
    } catch (error) {
      const failure = judgeFailure(error, attempt, { goodsReceiptId, unanswered, effects });
      refuse(failure.notice);
    }
  };

  /** No other scan is sent from the moment this one is being prepared. */
  const send = async (prepare: () => Promise<PreparedScan>) => {
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    setNotice(undefined);
    try {
      const prepared = await prepare();
      if ('notice' in prepared) refuse(prepared.notice);
      else await post(prepared);
    } finally {
      sendingNow.current = false;
      if (here.current) effects.settled();
      if (here.current) setSending(false);
    }
  };

  return {
    send,
    sending,
    notice,
    clearNotice: () => setNotice(undefined),
    /** Why a new scan may not be sent now: one is on its way, or one has no answer yet. */
    busy: (): 'sending' | 'locked' | undefined => {
      if (sendingNow.current) return 'sending';
      return unanswered.has(goodsReceiptId) ? 'locked' : undefined;
    },
    /** The send with no answer yet: what a press of "Send the scan again" sends. */
    unanswered: unanswered.get(goodsReceiptId),
  };
}
