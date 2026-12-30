import { useRef, useState } from 'react';
import { moveHandlingUnitsResultSchema } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice, type SendFailure } from '../commands/send-failure';
import { makeWithDateNow, type ReadDateNow } from '../putaway/putaway-queue';
import type { UnitStep } from './use-unit-step';

/** What was sent for a unit: the command, with whatever the step shows of it. */
interface SentCommand {
  command: { commandId: string };
}

interface UnitSendInput<Sent extends SentCommand> extends UnitStep<Sent> {
  path: string;
  readDateNow: ReadDateNow;
  failureOf: (error: unknown, sent: Sent) => SendFailure;
  /** Said while the command is being sent. */
  sendingKey: MessageKey;
  showNotice: (notice: Notice | undefined) => void;
}

/**
 * Whether the server settled the command, so that it need not be remembered. A send that was turned
 * away unjudged says nothing about an earlier send of the same command.
 */
function isSettled(outcome: SendFailure['outcome'], sentBefore: boolean): boolean {
  switch (outcome) {
    case 'alreadySaved':
    case 'refused':
      return true;
    case 'notJudged':
      return !sentBefore;
    case 'unknown':
      return false;
  }
}

export const isForbidden = (error: unknown) =>
  error instanceof FieldApiError && error.kind === FieldApiErrorKind.forbidden;

/** Sends one command for one unit from a step of the lookup, and posts it once (rule 11). */
export function useUnitSend<Sent extends SentCommand>(input: UnitSendInput<Sent>) {
  const { unit, unanswered, readDateNow, sendingKey, showNotice, onSaved, onForbidden } = input;
  const api = useFieldApi();
  const sendingNow = useRef(false);
  const [sending, setSending] = useState(false);

  const post = async (sent: Sent, sentBefore: boolean) => {
    // Kept before it is sent, so a worker who leaves and comes back cannot make a second one of it.
    unanswered.set(unit.id, sent);
    try {
      await api.send(input.path, sent.command, moveHandlingUnitsResultSchema);
      unanswered.delete(unit.id);
      onSaved({ wasAlreadySaved: false });
    } catch (error) {
      const failure = input.failureOf(error, sent);
      const settled = isSettled(failure.outcome, sentBefore);
      if (settled) unanswered.delete(unit.id);
      showNotice(failure.notice);
      if (failure.outcome === 'alreadySaved') onSaved({ wasAlreadySaved: true });
      // The step stays open while an earlier send has no answer: the worker can still send it again.
      if (settled && isForbidden(error)) onForbidden();
    }
  };

  /** Sends the command with no answer yet as it was, or else the one `newCommand` makes with the date of now. */
  const send = async (newCommand: (businessDate: string) => Sent) => {
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    showNotice(undefined);
    try {
      const earlier = unanswered.get(unit.id);
      const sent = earlier ?? (await makeWithDateNow(readDateNow, newCommand));
      // Cleared again, because Back or a scan while the date was read shows a notice. Without a date the button gives the reason.
      showNotice(undefined);
      if (sent !== undefined) await post(sent, earlier !== undefined);
    } finally {
      sendingNow.current = false;
      setSending(false);
    }
  };

  /** The answer to a command being sent must reach the worker, so the step stays open until it came. */
  const leave = () => {
    if (sendingNow.current) showNotice(wordsNotice(sendingKey));
    else input.back();
  };

  return { send, sending, isSending: () => sendingNow.current, leave };
}
