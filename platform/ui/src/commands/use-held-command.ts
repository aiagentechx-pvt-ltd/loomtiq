import { useState } from 'react';
import { useMessages } from '../provider/use-ui';

const HTTP_UNAUTHORIZED = 401;

type SendOutcome = 'refused' | 'notJudged' | 'unknown';

/**
 * What a failed send says about the command: the API clients mark their errors with an `outcome`.
 * An error without one (no network, an answer that is not the result) leaves it unknown.
 */
function outcomeOf(error: unknown): SendOutcome {
  if (error instanceof Error && 'outcome' in error) {
    if (error.outcome === 'refused' || error.outcome === 'notJudged') {
      return error.outcome;
    }
  }
  return 'unknown';
}

function isSignedOut(error: unknown): boolean {
  return error instanceof Error && 'status' in error && error.status === HTTP_UNAUTHORIZED;
}

/**
 * Keeps a command whose outcome is not known, so that the next press sends the same one again:
 * its id and its whole body, business date included. While `held` is set the form is locked and
 * the caller sends `held` instead of building a new command. An answer that judges the command,
 * accepted or refused, lets it go.
 */
export function useHeldCommand<Command extends object>() {
  const t = useMessages();
  const [held, setHeld] = useState<Command | null>(null);

  async function send<Result>(
    command: Command,
    post: (command: Command) => Promise<Result>,
  ): Promise<Result> {
    try {
      const result = await post(command);
      setHeld(null);
      return result;
    } catch (error) {
      const outcome = outcomeOf(error);
      if (outcome === 'refused') {
        setHeld(null);
      }
      if (outcome === 'unknown') {
        setHeld(command);
      }
      throw error;
    }
  }

  /** What to tell the person after a send that was not judged. A refusal has the server's words. */
  function notJudgedWords(error: unknown): string {
    if (outcomeOf(error) !== 'notJudged' || !(error instanceof Error)) {
      return t('floor.receive.action.unknown');
    }
    if (isSignedOut(error)) {
      return t(
        held === null ? 'floor.receive.action.signedOut' : 'floor.receive.action.signedOutUnknown',
      );
    }
    // A command held before this send is still unknown, whatever turned this send away.
    return held === null ? error.message : `${error.message} ${t('floor.receive.action.unknown')}`;
  }

  return { held, send, notJudgedWords };
}
