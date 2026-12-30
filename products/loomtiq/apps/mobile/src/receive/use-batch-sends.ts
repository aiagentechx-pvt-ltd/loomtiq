import { useEffect, useRef, useState } from 'react';
import {
  receivedUnitErrors,
  recordReceivedUnitSchema,
  type ReceivedPackages,
  type RecordReceivedUnitInput,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { FieldApiError } from '@loomtiq/mobile-kit';
import { useFieldApi } from '../api/field-api-context';
import {
  sendFailureWith,
  wordsNotice,
  type Notice,
  type SendOutcome,
} from '../commands/send-failure';
import type { ReadDateNow } from '../putaway/putaway-queue';
import { DATE_REASONS, type PalletInHand } from './receive-pallets';
import { isPalletGone, RECORDING_WORDS, recordUnit, type UnansweredScans } from './use-scan-sends';

type Declared = ReceivedPackages['rows'][number];

/** How far one package of the batch is. */
export type BatchSendState =
  | { kind: 'waiting' | 'sending' | 'recorded' }
  /** Someone recorded it first, so nothing is left to send. */
  | { kind: 'recordedBefore' }
  | { kind: 'failed'; notice: Notice };

export interface BatchSend {
  declared: Declared;
  state: BatchSendState;
}

export interface BatchSendsInput {
  goodsReceiptId: string;
  pallet: PalletInHand;
  readDateNow: ReadDateNow;
  /** Shared with the single scans of the receipt: one command at most is without an answer (rule 11). */
  unanswered: UnansweredScans;
  /** The server answered that the pallet is closed. */
  palletWasClosed: () => void;
  /** The server judged at least one package: the receipt, its units and its pallets are read again. */
  judged: () => void;
}

/** The command to record a unit that has no answer yet. */
function keptCommand(unanswered: UnansweredScans, goodsReceiptId: string) {
  const kept = unanswered.get(goodsReceiptId);
  return kept?.kind === 'record' ? kept.command : undefined;
}

/** What one send came to. After `stops` the next package would fail for the same reason. */
interface Sent {
  state: BatchSendState;
  wasJudged: boolean;
  stops: boolean;
}

const isRecorded = ({ kind }: BatchSendState) => kind === 'recorded' || kind === 'recordedBefore';

/** What a failed send says about the package, and whether its command is judged. */
function judgeFailure(error: unknown): { state: BatchSendState; outcome: SendOutcome } {
  const { outcome, notice } = sendFailureWith(error, RECORDING_WORDS);
  if (outcome === 'alreadySaved') return { state: { kind: 'recorded' }, outcome };
  const isReceived =
    error instanceof FieldApiError && error.code === receivedUnitErrors.packageAlreadyReceived.code;
  return { state: isReceived ? { kind: 'recordedBefore' } : { kind: 'failed', notice }, outcome };
}

/**
 * Sends one package. A command whose outcome is not known is kept, also when the batch is left: it is
 * then the only one that may be sent for the receipt, and goes again as it was (rule 11).
 */
function usePackageSend(input: BatchSendsInput) {
  const { goodsReceiptId, pallet, readDateNow, unanswered, palletWasClosed } = input;
  const api = useFieldApi();

  const commandFor = async (
    packageId: string,
  ): Promise<{ command: RecordReceivedUnitInput } | { notice: Notice }> => {
    const kept = keptCommand(unanswered, goodsReceiptId);
    if (kept?.packageId === packageId) return { command: kept };
    const now = await readDateNow();
    if (now.kind !== 'date') return { notice: wordsNotice(DATE_REASONS[now.kind]) };
    const command = recordReceivedUnitSchema.parse({
      commandId: newUuidV7(),
      businessDate: now.date,
      goodsReceiptId,
      packageId,
      attributes: [],
      pallet,
    });
    return { command };
  };

  return async ({ packageId }: Declared): Promise<Sent> => {
    const prepared = await commandFor(packageId);
    if ('notice' in prepared) {
      const state = { kind: 'failed', notice: prepared.notice } as const;
      return { state, wasJudged: false, stops: true };
    }
    const { command } = prepared;
    try {
      await recordUnit(api, command);
      unanswered.delete(goodsReceiptId);
      return { state: { kind: 'recorded' }, wasJudged: true, stops: false };
    } catch (error) {
      const { state, outcome } = judgeFailure(error);
      const wasJudged = outcome === 'refused' || outcome === 'alreadySaved';
      if (wasJudged) unanswered.delete(goodsReceiptId);
      if (outcome === 'unknown') unanswered.set(goodsReceiptId, { kind: 'record', command });
      const isGone = isPalletGone(error);
      if (isGone) palletWasClosed();
      return { state, wasJudged, stops: !wasJudged || isGone };
    }
  };
}

function withFirst(packages: readonly Declared[], firstId: string | undefined): Declared[] {
  const isFirst = ({ packageId }: Declared) => packageId === firstId;
  return [...packages.filter(isFirst), ...packages.filter((row) => !isFirst(row))];
}

/** One run of sends at a time. `here` turns false when the batch is no longer shown. */
function useLoneRun() {
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const here = useRef(true);
  useEffect(
    () => () => {
      here.current = false;
    },
    [],
  );
  const runAlone = async (run: () => Promise<void>) => {
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    try {
      await run();
    } finally {
      sendingNow.current = false;
      if (here.current) setSending(false);
    }
  };
  return { here, sending, runAlone };
}

/** Records the packages of a batch one after the other, each once. Those that failed can be sent again. */
export function useBatchSends(input: BatchSendsInput) {
  const [palletClosed, setPalletClosed] = useState(false);
  const sendPackage = usePackageSend({
    ...input,
    palletWasClosed: () => {
      setPalletClosed(true);
      input.palletWasClosed();
    },
  });
  const [sends, setSends] = useState<readonly BatchSend[]>([]);
  const { here, sending, runAlone } = useLoneRun();

  const show = (declared: Declared, state: BatchSendState) => {
    if (!here.current) return;
    setSends((before) =>
      before.map((send) =>
        send.declared.packageId === declared.packageId ? { declared, state } : send,
      ),
    );
  };

  /** Sends them in order and says whether the server judged any; stops where the next would fail too. */
  const sendInOrder = async (packages: readonly Declared[]): Promise<boolean> => {
    let anyJudged = false;
    for (const declared of packages) {
      if (!here.current) break;
      show(declared, { kind: 'sending' });
      const { state, wasJudged, stops } = await sendPackage(declared);
      show(declared, state);
      anyJudged ||= wasJudged;
      if (stops) break;
    }
    return anyJudged;
  };

  const sendAll = (packages: readonly Declared[]) =>
    runAlone(async () => {
      if (await sendInOrder(packages)) input.judged();
    });

  const unsent = sends.filter(({ state }) => !isRecorded(state));
  const keptId = keptCommand(input.unanswered, input.goodsReceiptId)?.packageId;
  return {
    sends,
    sending,
    unsentCount: unsent.length,
    /** What is lost when the batch is left: a command with no answer stays with the delivery. */
    lostCount: unsent.filter(({ declared }) => declared.packageId !== keptId).length,
    palletClosed,
    start: (packages: readonly Declared[]) => {
      setSends(packages.map((declared) => ({ declared, state: { kind: 'waiting' } })));
      void sendAll(packages);
    },
    /** The package whose command has no answer goes first: nothing else may be sent before it is judged. */
    sendAgain: () => {
      void sendAll(
        withFirst(
          unsent.map(({ declared }) => declared),
          keptId,
        ),
      );
    },
  };
}
