import { useState } from 'react';
import { useHeldCommand, useIntentCommandId, type CommandPlace } from '@loomtiq/ui/form';
import { isAlreadySaved } from '@loomtiq/write/envelope';
import { InventoryCommandFailure } from './http-inventory-command-api';

/** What the last command left to say, and what it was about. */
type PageCommandOutcome<About> =
  { kind: 'done'; about: About } | { kind: 'failed'; about: About; words: string } | null;

export interface PageHeldCommandOptions<Attempt, About, Result> extends CommandPlace<Attempt> {
  /** Undefined while the app gives no way to send it: nothing is sent then. */
  post: ((attempt: Attempt) => Promise<Result>) | undefined;
  /** Names the command for the person. */
  aboutOf: (attempt: Attempt) => About;
  /** Called when it is known to be saved. The result is null when only an earlier send had it. */
  onSaved: (result: Result | null) => void;
  /** Called after a refusal: the stock may no longer be what the page shows. */
  onRefused?: () => void;
}

/** Sends one command at a time and keeps it, with its id, while its answer is not known. */
function useCommandSend<Attempt extends object, About, Result>(
  options: PageHeldCommandOptions<Attempt, About, Result>,
) {
  const { place, schema, post, aboutOf, onSaved, onRefused } = options;
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({ place, schema });
  const [outcome, setOutcome] = useState<PageCommandOutcome<About>>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function sendAttempt(attempt: Attempt) {
    if (post === undefined) return;
    const about = aboutOf(attempt);
    setOutcome(null);
    setIsBusy(true);
    try {
      const result = await send(attempt, post);
      setOutcome({ kind: 'done', about });
      onSaved(result);
    } catch (error) {
      const isRefused = error instanceof InventoryCommandFailure;
      const words = isRefused ? error.message : notJudgedWords(error);
      setOutcome({ kind: 'failed', about, words });
      if (isRefused) onRefused?.();
      if (isAlreadySaved(error)) onSaved(null);
    } finally {
      setIsBusy(false);
    }
  }

  return { unanswered: held, offer, dropOffer, outcome, setOutcome, isBusy, sendAttempt };
}

/**
 * One dialog of a page and the command it sends. The page owns this, not the dialog: a command whose
 * answer was lost is kept after the dialog closes, and is sent again with the same command id.
 */
export function usePageHeldCommand<Attempt extends object, About, Result, Opened>(
  options: PageHeldCommandOptions<Attempt, About, Result>,
) {
  const ids = useIntentCommandId();
  const [opened, setOpened] = useState<Opened | null>(null);
  const { unanswered, offer, dropOffer, outcome, setOutcome, isBusy, sendAttempt } = useCommandSend(
    {
      ...options,
      onSaved: (result) => {
        ids.finish();
        setOpened(null);
        options.onSaved(result);
      },
    },
  );

  return {
    ids,
    sendAttempt,
    /** Says why what the person entered cannot be sent. */
    failHere: (about: About, words: string) => setOutcome({ kind: 'failed', about, words }),
    openOn: (next: Opened) => {
      setOutcome(null);
      setOpened(next);
    },
    /** What the page and the dialogs use. */
    page: {
      /** What the open dialog is about, or null. */
      opened,
      close: () => {
        // The answer of a running command belongs to this dialog, not to the next one.
        if (isBusy) return;
        setOpened(null);
        // Without an answer the words stay: the notice on the page offers to send it again.
        if (unanswered === null) setOutcome(null);
      },
      outcome,
      dismissOutcome: () => setOutcome(null),
      isBusy,
      /** The command whose answer was lost, or null. No other one starts before it is settled. */
      unanswered,
      offer,
      sendAgain: async () => {
        if (unanswered !== null) await sendAttempt(unanswered);
      },
      drop: () => {
        dropOffer();
        setOutcome(null);
      },
    },
  };
}
