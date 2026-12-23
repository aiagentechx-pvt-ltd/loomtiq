import { useEffect, useRef, useState } from 'react';
import {
  purchasingCommandPaths,
  recordUnloadingSchema,
  unloadingResultSchema,
  type RecordUnloadingInput,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { useFieldApi } from '../api/field-api-context';
import {
  sendFailureWith,
  wordsNotice,
  type Notice,
  type SendFailure,
  type SendWords,
} from '../commands/send-failure';

const UNLOADING_WORDS: SendWords = {
  forbidden: 'floor.receive.action.forbidden',
  signedOut: 'floor.receive.action.signedOut',
  unknown: 'floor.receive.action.unknown',
};

export type PausedOrResumed = 'pause' | 'resume';

/** A send with no answer yet: the command as it was first sent, and what it asks for. */
interface Unanswered {
  command: RecordUnloadingInput;
  action: PausedOrResumed;
}

/**
 * The sends whose outcome is not known, by goods receipt. The screen keeps them while it is
 * open, so one outlives a new read of its receipt: the same body, with the same `commandId`, is the only thing
 * that may be sent for that receipt until the server answers (rule 11).
 */
export type UnansweredSends = Map<string, Unanswered>;

/** What the server did with a command it judged: it applied it, or it refused it. */
export type Judgement = 'applied' | 'refused';

/** The failed sends the server judged; after any other the command waits for its answer. */
const JUDGEMENTS: Partial<Record<SendFailure['outcome'], Judgement>> = {
  refused: 'refused',
  alreadySaved: 'applied',
};

interface Judging {
  unanswered: UnansweredSends;
  onJudged: (judgement: Judgement) => void;
}

/** What a failed send means: a judged command is let go, one with no known outcome is kept for the retry. */
function judgeFailure(
  error: unknown,
  attempt: Unanswered,
  { unanswered, onJudged }: Judging,
): SendFailure {
  const { goodsReceiptId } = attempt.command;
  const failure = sendFailureWith(error, UNLOADING_WORDS);
  const judgement = JUDGEMENTS[failure.outcome];
  if (judgement !== undefined) {
    unanswered.delete(goodsReceiptId);
    onJudged(judgement);
  }
  if (failure.outcome === 'unknown') unanswered.set(goodsReceiptId, attempt);
  return failure;
}

/**
 * Pause and resume of one goods receipt's unloading. One `commandId` is made per intent. A send
 * whose outcome is not known keeps its body and id. A 401 or 403 on a retry does not free it.
 * `onJudged` runs when the server answered either way, so the screen reads the receipt again.
 */
export function useUnloadingAction(
  goodsReceiptId: string,
  unanswered: UnansweredSends,
  onJudged: (judgement: Judgement) => void,
) {
  const api = useFieldApi();
  const sendingNow = useRef(false);
  const here = useRef(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    unanswered.has(goodsReceiptId) ? wordsNotice(UNLOADING_WORDS.unknown) : undefined,
  );
  useEffect(
    () => () => {
      here.current = false;
    },
    [],
  );

  const send = async (action: PausedOrResumed, reason: string | null) => {
    if (sendingNow.current) return;
    const attempt: Unanswered = unanswered.get(goodsReceiptId) ?? {
      command: recordUnloadingSchema.parse({
        commandId: newUuidV7(),
        goodsReceiptId,
        action,
        reason,
      }),
      action,
    };
    sendingNow.current = true;
    setSending(true);
    setNotice(undefined);
    try {
      await api.send(
        purchasingCommandPaths.recordUnloading.replace('{goodsReceiptId}', goodsReceiptId),
        attempt.command,
        unloadingResultSchema,
      );
      unanswered.delete(goodsReceiptId);
      onJudged('applied');
    } catch (error) {
      const failure = judgeFailure(error, attempt, { unanswered, onJudged });
      if (here.current) setNotice(failure.notice);
    } finally {
      sendingNow.current = false;
      if (here.current) setSending(false);
    }
  };

  return {
    send,
    sending,
    notice,
    /** The action of a send with no answer yet: it is what a press sends again. */
    unansweredAction: unanswered.get(goodsReceiptId)?.action,
  };
}
