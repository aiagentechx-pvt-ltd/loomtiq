import { useState } from 'react';
import { z } from 'zod';
import {
  saveExpectedReceiptSchema,
  type ExpectedReceiptResult,
  type SaveExpectedReceiptInput,
} from '@loomtiq/contracts';
import { newCommandId, useHeldCommand } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import { refusalText } from './new-expected-receipt-logic';
import type { ExpectedReceiptWriteResult, PurchasingEntryApi } from './purchasing-read-api';

/** The save and the submit that follows it, kept together until the receipt is submitted. */
const saveAndSubmitSchema = z.object({
  save: saveExpectedReceiptSchema,
  submitCommandId: z.uuid(),
});

type SaveAndSubmit = z.infer<typeof saveAndSubmitSchema>;

/**
 * The receipt is saved and its submit did not go through. It names no `outcome`, so the held command
 * is kept: the board does not list a draft, so letting it go would leave one nobody can find.
 */
class NotSubmittedError extends Error {
  /** `refusal` is null when the server did not judge the submit; `cause` then says why. */
  constructor(
    readonly refusal: WriteFailureBody | null,
    cause?: unknown,
  ) {
    super('The expected receipt is saved, but it was not submitted.', { cause });
  }
}

async function submitSaved(
  api: PurchasingEntryApi,
  receipt: ExpectedReceiptResult,
  submitCommandId: string,
): Promise<ExpectedReceiptWriteResult> {
  const submitted = await api
    .submitExpectedReceipt({
      commandId: submitCommandId,
      expectedReceiptId: receipt.expectedReceiptId,
      expectedVersion: receipt.version,
    })
    .catch((error: unknown) => {
      throw new NotSubmittedError(null, error);
    });
  if (!submitted.ok) {
    throw new NotSubmittedError(submitted.failure);
  }
  return submitted;
}

/** How a press ended: submitted, the save refused, or not finished with the words to show. */
export type SubmitOutcome =
  | { kind: 'submitted' }
  | { kind: 'refused'; command: SaveExpectedReceiptInput; failure: WriteFailureBody }
  | { kind: 'unfinished'; words: string };

/**
 * Saves an expected receipt and then submits it, as one held command. Sending it again repeats what
 * has not gone through: only the submit once the save was accepted on this screen, or both after a
 * reload, where the server replays the save by its command id.
 */
export function useSubmitExpectedReceipt(api: PurchasingEntryApi) {
  const t = useMessages();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    place: 'purchasing.newExpectedReceipt',
    schema: saveAndSubmitSchema,
  });
  const [isBusy, setIsBusy] = useState(false);
  const [saved, setSaved] = useState<ExpectedReceiptResult | null>(null);

  function wordsOf(error: unknown): string {
    if (!(error instanceof NotSubmittedError)) {
      return notJudgedWords(error);
    }
    return error.refusal === null ? notJudgedWords(error.cause) : refusalText(error.refusal, t);
  }

  async function saveThenSubmit(command: SaveAndSubmit): Promise<ExpectedReceiptWriteResult> {
    if (saved !== null) {
      return submitSaved(api, saved, command.submitCommandId);
    }
    const outcome = await api.saveExpectedReceipt(command.save);
    if (!outcome.ok) {
      return outcome;
    }
    setSaved(outcome.result);
    return submitSaved(api, outcome.result, command.submitCommandId);
  }

  async function sendCommand(command: SaveAndSubmit): Promise<SubmitOutcome> {
    setIsBusy(true);
    try {
      const outcome = await send(command, saveThenSubmit);
      if (!outcome.ok) {
        return { kind: 'refused', command: command.save, failure: outcome.failure };
      }
      setSaved(null);
      return { kind: 'submitted' };
    } catch (error) {
      return { kind: 'unfinished', words: wordsOf(error) };
    } finally {
      setIsBusy(false);
    }
  }

  return {
    offer,
    dropOffer: () => {
      dropOffer();
      setSaved(null);
    },
    isBusy,
    /** A command is on its way or its result is not known: the form shows what was sent and cannot change. */
    isLocked: isBusy || held !== null,
    held,
    /** The save went through on this screen and only the submit is left. */
    isSaved: saved !== null,
    submit: (save: SaveExpectedReceiptInput) =>
      sendCommand({ save, submitCommandId: newCommandId() }),
    sendAgain: sendCommand,
  };
}
