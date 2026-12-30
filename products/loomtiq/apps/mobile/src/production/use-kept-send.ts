import { useRef, useState } from 'react';
import type { FieldApi } from '@loomtiq/mobile-kit';
import type { z } from 'zod';
import { useFieldApi } from '../api/field-api-context';
import { sendFailureWith, type Notice, type SendWords } from '../commands/send-failure';
import { makeWithDateNow, type ReadDateNow } from '../putaway/putaway-queue';

/** A command that was sent, with what the screen showed for it. */
export interface KeptSend<Command, Work> {
  command: Command;
  work: Work;
}

/**
 * The commands without an answer, by the key their screen gives. A screen keeps them outside itself, because Back
 * or an idle sign-out can take it away before the answer comes. Entered afresh, the same work would
 * get a new `commandId` and post twice (rule 11). They last as long as the app runs.
 */
type KeptSends<Command, Work> = Map<string, KeptSend<Command, Work>>;

/** Where a command goes, what answers it, and the words of its failures. */
export interface SendTarget<Command, Work, Result> {
  path: Parameters<FieldApi['send']>[0];
  resultSchema: z.ZodType<Result>;
  words: SendWords;
  kept: KeptSends<Command, Work>;
}

interface SendOutcomes<Command, Work, Result> {
  /** Whose command it is: the employee code, with the record where one person can have several on their way. */
  keptUnder: string;
  /** Without a result the server said only that an earlier send was saved. */
  onSaved: (sent: KeptSend<Command, Work>, result: Result | undefined) => void;
  onRefused: () => void;
  setNotice: (notice: Notice | undefined) => void;
}

/** What is to be sent, or why it cannot be. */
export type Prepared<Command, Work> = KeptSend<Command, Work> | { notice: Notice };

/** Runs one send at a time, from its first step to its answer. A send that comes meanwhile does nothing. */
function useOneAtATime() {
  const isSending = useRef(false);
  const [sending, setSending] = useState(false);
  const run = async (send: () => Promise<void>) => {
    if (isSending.current) {
      return;
    }
    isSending.current = true;
    setSending(true);
    try {
      await send();
    } finally {
      isSending.current = false;
      setSending(false);
    }
  };
  return { isSending, sending, run };
}

/** Sends one command, and keeps it to send again as it was while its outcome is not known. */
export function useKeptSend<Command, Work, Result>(
  { path, resultSchema, words, kept }: SendTarget<Command, Work, Result>,
  { keptUnder, onSaved, onRefused, setNotice }: SendOutcomes<Command, Work, Result>,
) {
  const api = useFieldApi();
  const { isSending, sending, run } = useOneAtATime();
  const [unanswered, setUnanswered] = useState(() => kept.get(keptUnder));

  /** A late answer to an older send leaves the command of a newer one as it is kept. */
  const settle = (sent: KeptSend<Command, Work>, isAnswered: boolean) => {
    setUnanswered(isAnswered ? undefined : sent);
    if (isAnswered && kept.get(keptUnder) === sent) {
      kept.delete(keptUnder);
    }
  };

  const showFailure = (error: unknown, sent: KeptSend<Command, Work>) => {
    const { outcome, notice } = sendFailureWith(error, words);
    const mayBeSaved =
      outcome === 'unknown' || (outcome === 'notJudged' && unanswered !== undefined);
    settle(sent, !mayBeSaved);
    if (outcome === 'alreadySaved') {
      onSaved(sent, undefined);
      return;
    }
    setNotice(notice);
    if (outcome === 'refused') {
      onRefused();
    }
  };

  const post = async (sent: KeptSend<Command, Work>) => {
    // Kept before it goes out: the screen may be gone when the answer comes.
    kept.set(keptUnder, sent);
    try {
      const result = await api.send(path, sent.command, resultSchema);
      settle(sent, true);
      onSaved(sent, result);
    } catch (error) {
      showFailure(error, sent);
    }
  };

  /** Sends the command with no answer yet as it was, or else the one `prepare` makes with the date of now. */
  const send = (
    readDateNow: ReadDateNow,
    prepare: (businessDate: string) => Prepared<Command, Work>,
  ) =>
    run(async () => {
      setNotice(undefined);
      const sent = unanswered ?? (await makeWithDateNow(readDateNow, prepare));
      // Set again, because a scan refused while the date was read shows a notice. Without a date the button gives the reason.
      setNotice(sent !== undefined && 'notice' in sent ? sent.notice : undefined);
      if (sent !== undefined && !('notice' in sent)) await post(sent);
    });

  return { isSending, sending, unanswered, send };
}
