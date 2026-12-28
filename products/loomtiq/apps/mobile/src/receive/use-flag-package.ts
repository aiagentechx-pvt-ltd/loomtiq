import { useEffect, useRef, useState } from 'react';
import {
  flagPackageIssueSchema,
  packageIssuePaths,
  packageIssueResultSchema,
  type FlagPackageIssueInput,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { useFieldApi } from '../api/field-api-context';
import {
  sendFailureWith,
  wordsNotice,
  type Notice,
  type SendWords,
} from '../commands/send-failure';
import type { Judgement } from './use-unloading-action';

const FLAG_WORDS: SendWords = {
  forbidden: 'floor.receive.flag.forbidden',
  signedOut: 'floor.receive.action.signedOut',
  unknown: 'floor.receive.record.unknown',
};

/** The declared package a worker flags. */
export interface PackageToFlag {
  packageId: string;
  packageCode: string;
}

interface NewFlag {
  packageToFlag: PackageToFlag;
  reasonCode: string;
  /** The file ids of the photos, or nothing when one could not be uploaded: no flag is sent then. */
  uploadPhotos: () => Promise<string[] | undefined>;
}

/** A flag as it was first sent, and the code its notice names the package by. */
interface SentFlag {
  command: FlagPackageIssueInput;
  packageCode: string;
}

/** What a flag was told, with its package: another package may be in hand when the answer comes. */
export interface FlagNotice {
  packageCode: string;
  notice: Notice;
}

/**
 * The flags whose outcome is not known, by goods receipt. The screen keeps them while it is open:
 * the same body, with the same `commandId`, is the only flag that may be sent for that receipt
 * until the server answers (rule 11).
 */
export type UnansweredFlags = Map<string, SentFlag>;

interface FlagInput {
  goodsReceiptId: string;
  unanswered: UnansweredFlags;
  /** The server answered, either way: the receipt and its package issues are read again. */
  onJudged: (judgement: Judgement) => void;
  /** The server has the flag, from this send or an earlier one. */
  onSaved: () => void;
}

function noticeOfUnanswered(sent: SentFlag | undefined): FlagNotice | undefined {
  if (sent === undefined) return undefined;
  return { packageCode: sent.packageCode, notice: wordsNotice(FLAG_WORDS.unknown) };
}

/** Runs one send at a time, and knows whether the worker is still on the screen. */
function useOneSend() {
  const sendingNow = useRef(false);
  const here = useRef(true);
  const [sending, setSending] = useState(false);
  useEffect(
    () => () => {
      here.current = false;
    },
    [],
  );
  const run = async (task: () => Promise<void>) => {
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    try {
      await task();
    } finally {
      sendingNow.current = false;
      if (here.current) setSending(false);
    }
  };
  return { run, sending, isHere: () => here.current };
}

/**
 * What a failed send means. A judged flag is let go, and one with no known outcome is kept for the
 * retry. `notJudged` (401, 403) changes nothing: a first flag was never kept, and a repeated one
 * stays kept, because its earlier send may have been saved.
 */
function judgeFailure(error: unknown, sent: SentFlag, input: FlagInput): Notice {
  const { goodsReceiptId, unanswered, onJudged, onSaved } = input;
  const { notice, outcome } = sendFailureWith(error, FLAG_WORDS);
  if (outcome === 'unknown') unanswered.set(goodsReceiptId, sent);
  if (outcome === 'refused' || outcome === 'alreadySaved') {
    unanswered.delete(goodsReceiptId);
    if (outcome === 'alreadySaved') onSaved();
    onJudged(outcome === 'refused' ? 'refused' : 'applied');
  }
  return notice;
}

/**
 * Flags a declared package with a reason and its photos, one flag at a time from the first photo to
 * the answer. A flag whose outcome is not known keeps its body and id; a 401 or 403 on a retry does
 * not free it.
 */
export function useFlagPackage(input: FlagInput) {
  const { goodsReceiptId, unanswered, onJudged, onSaved } = input;
  const api = useFieldApi();
  const { run, sending, isHere } = useOneSend();
  const [flagNotice, setFlagNotice] = useState(() =>
    noticeOfUnanswered(unanswered.get(goodsReceiptId)),
  );

  const post = async (sent: SentFlag) => {
    setFlagNotice(undefined);
    try {
      await api.send(
        packageIssuePaths.flag.replace('{goodsReceiptId}', goodsReceiptId),
        sent.command,
        packageIssueResultSchema,
      );
      unanswered.delete(goodsReceiptId);
      onSaved();
      onJudged('applied');
    } catch (error) {
      const notice = judgeFailure(error, sent, input);
      if (isHere()) setFlagNotice({ packageCode: sent.packageCode, notice });
    }
  };

  const uploadAndPost = async ({ packageToFlag, reasonCode, uploadPhotos }: NewFlag) => {
    setFlagNotice(undefined);
    const photoFileIds = await uploadPhotos();
    // A worker who left meanwhile could flag the package again without knowing of this flag.
    if (photoFileIds === undefined || !isHere()) return;
    const { packageId, packageCode } = packageToFlag;
    const command = flagPackageIssueSchema.parse({
      commandId: newUuidV7(),
      goodsReceiptId,
      packageId,
      reasonCode,
      photoFileIds,
    });
    await post({ command, packageCode });
  };

  const pending = unanswered.get(goodsReceiptId);
  return {
    sending,
    flagNotice,
    clearNotice: () => setFlagNotice(undefined),
    flag: (newFlag: NewFlag) => void run(() => uploadAndPost(newFlag)),
    /** Present while a flag has no answer: no other flag may be sent. */
    sendAgain: pending === undefined ? undefined : () => void run(() => post(pending)),
  };
}
