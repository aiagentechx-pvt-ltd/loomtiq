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
}

function noticeOfUnanswered(sent: SentFlag | undefined): FlagNotice | undefined {
  if (sent === undefined) return undefined;
  return { packageCode: sent.packageCode, notice: wordsNotice(FLAG_WORDS.unknown) };
}

/**
 * Flags a declared package with a reason, one send at a time. A flag whose outcome is not known
 * keeps its body and id; a 401 or 403 on a retry does not free it.
 */
export function useFlagPackage({ goodsReceiptId, unanswered, onJudged }: FlagInput) {
  const api = useFieldApi();
  const sendingNow = useRef(false);
  const here = useRef(true);
  const [sending, setSending] = useState(false);
  const [flagNotice, setFlagNotice] = useState(() =>
    noticeOfUnanswered(unanswered.get(goodsReceiptId)),
  );
  useEffect(
    () => () => {
      here.current = false;
    },
    [],
  );

  /**
   * A judged flag is let go, and one with no known outcome is kept for the retry. `notJudged` (401,
   * 403) changes nothing: a first flag was never kept, and a repeated one stays kept, because its
   * earlier send may have been saved.
   */
  const judgeFailure = (error: unknown, sent: SentFlag): Notice => {
    const { notice, outcome } = sendFailureWith(error, FLAG_WORDS);
    if (outcome === 'unknown') unanswered.set(goodsReceiptId, sent);
    if (outcome === 'refused' || outcome === 'alreadySaved') {
      unanswered.delete(goodsReceiptId);
      onJudged(outcome === 'refused' ? 'refused' : 'applied');
    }
    return notice;
  };

  const send = async (sent: SentFlag) => {
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    setFlagNotice(undefined);
    try {
      await api.send(
        packageIssuePaths.flag.replace('{goodsReceiptId}', goodsReceiptId),
        sent.command,
        packageIssueResultSchema,
      );
      unanswered.delete(goodsReceiptId);
      onJudged('applied');
    } catch (error) {
      const notice = judgeFailure(error, sent);
      if (here.current) setFlagNotice({ packageCode: sent.packageCode, notice });
    } finally {
      sendingNow.current = false;
      if (here.current) setSending(false);
    }
  };

  const pending = unanswered.get(goodsReceiptId);
  return {
    sending,
    flagNotice,
    flag: ({ packageId, packageCode }: PackageToFlag, reasonCode: string) => {
      const command = flagPackageIssueSchema.parse({
        commandId: newUuidV7(),
        goodsReceiptId,
        packageId,
        reasonCode,
      });
      void send({ command, packageCode });
    },
    /** Present while a flag has no answer: no other flag may be sent. */
    sendAgain: pending === undefined ? undefined : () => void send(pending),
  };
}
