import { useEffect, useRef, useState } from 'react';
import {
  recordReceivedUnitSchema,
  type ReceivedPackages,
  type RecordReceivedUnitInput,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { useFieldApi } from '../api/field-api-context';
import { sendFailureWith, wordsNotice, type Notice } from '../commands/send-failure';
import type { ReadDateNow } from '../putaway/putaway-queue';
import { DATE_REASONS, type PalletInHand } from './receive-pallets';
import { isPalletGone, RECORDING_WORDS, recordUnit } from './use-scan-sends';

type Declared = ReceivedPackages['rows'][number];

/** How far one package of the batch is. */
export type BatchSendState =
  { kind: 'waiting' | 'sending' | 'recorded' } | { kind: 'failed'; notice: Notice };

export interface BatchSend {
  declared: Declared;
  state: BatchSendState;
}

export interface BatchSendsInput {
  goodsReceiptId: string;
  pallet: PalletInHand;
  readDateNow: ReadDateNow;
  /** The server answered that the pallet is closed. */
  palletWasClosed: () => void;
  /** The server judged at least one package: the receipt, its units and its pallets are read again. */
  judged: () => void;
}

/** What one send came to. After `stops` the next package would fail for the same reason. */
interface Sent {
  state: BatchSendState;
  wasJudged: boolean;
  stops: boolean;
}

const RECORDED: BatchSendState = { kind: 'recorded' };
const failed = (notice: Notice): BatchSendState => ({ kind: 'failed', notice });

/** Sends one package. A command whose outcome is not known is kept, and is the only one sent for that package (rule 11). */
function usePackageSend({ goodsReceiptId, pallet, readDateNow, palletWasClosed }: BatchSendsInput) {
  const api = useFieldApi();
  const unanswered = useRef(new Map<string, RecordReceivedUnitInput>());

  const commandFor = async (packageId: string): Promise<RecordReceivedUnitInput | Notice> => {
    const kept = unanswered.current.get(packageId);
    if (kept !== undefined) return kept;
    const now = await readDateNow();
    if (now.kind !== 'date') return wordsNotice(DATE_REASONS[now.kind]);
    return recordReceivedUnitSchema.parse({
      commandId: newUuidV7(),
      businessDate: now.date,
      goodsReceiptId,
      packageId,
      attributes: [],
      pallet,
    });
  };

  return async ({ packageId }: Declared): Promise<Sent> => {
    const command = await commandFor(packageId);
    if ('kind' in command) return { state: failed(command), wasJudged: false, stops: true };
    unanswered.current.set(packageId, command);
    try {
      await recordUnit(api, command);
      unanswered.current.delete(packageId);
      return { state: RECORDED, wasJudged: true, stops: false };
    } catch (error) {
      const { outcome, notice } = sendFailureWith(error, RECORDING_WORDS);
      const wasJudged = outcome === 'refused' || outcome === 'alreadySaved';
      if (wasJudged) unanswered.current.delete(packageId);
      const isGone = isPalletGone(error);
      if (isGone) palletWasClosed();
      const state = outcome === 'alreadySaved' ? RECORDED : failed(notice);
      return { state, wasJudged, stops: !wasJudged || isGone };
    }
  };
}

/** Records the packages of a batch one after the other, each once. Those that failed can be sent again. */
export function useBatchSends(input: BatchSendsInput) {
  const sendPackage = usePackageSend(input);
  const [sends, setSends] = useState<readonly BatchSend[]>([]);
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const here = useRef(true);
  useEffect(
    () => () => {
      here.current = false;
    },
    [],
  );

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

  const sendAll = async (packages: readonly Declared[]) => {
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    const anyJudged = await sendInOrder(packages);
    sendingNow.current = false;
    if (anyJudged) input.judged();
    if (here.current) setSending(false);
  };

  const unsent = sends.filter(({ state }) => state.kind !== 'recorded');
  return {
    sends,
    sending,
    unsentCount: unsent.length,
    start: (packages: readonly Declared[]) => {
      setSends(packages.map((declared) => ({ declared, state: { kind: 'waiting' } })));
      void sendAll(packages);
    },
    sendAgain: () => void sendAll(unsent.map(({ declared }) => declared)),
  };
}
