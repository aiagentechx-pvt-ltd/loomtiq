import { useEffect, useState } from 'react';
import type { z } from 'zod';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { useCommandOwner } from './command-owner';
import {
  deleteKeptCommand,
  keepCommand,
  placeKeyOf,
  readKeptCommand,
  type KeptCommand,
} from './kept-commands';

const HTTP_UNAUTHORIZED = 401;

const MARKED_OUTCOMES = ['refused', 'alreadySaved', 'notJudged'] as const;

type SendOutcome = (typeof MARKED_OUTCOMES)[number] | 'unknown';

/**
 * What a failed send says about the command: the API clients mark their errors with an `outcome`.
 * An error without one (no network, an answer that is not the result) leaves it unknown.
 */
function outcomeOf(error: unknown): SendOutcome {
  if (!(error instanceof Error && 'outcome' in error)) {
    return 'unknown';
  }
  const { outcome } = error;
  return MARKED_OUTCOMES.find((marked) => marked === outcome) ?? 'unknown';
}

function isSignedOut(error: unknown): boolean {
  return error instanceof Error && 'status' in error && error.status === HTTP_UNAUTHORIZED;
}

/** Where a command is kept in the browser, and what makes a stored body one this screen can send. */
export interface CommandPlace<Command> {
  /** The screen and, when it works on one record, the record: `inventory.issue:<request id>`. */
  place: string;
  schema: z.ZodType<Command>;
}

/**
 * A command found in the browser, and its result was never known. `cannotSend` is too old, or the
 * screen no longer accepts its body, so the person has to check whether it was saved.
 */
export interface HeldCommandOffer {
  kind: 'sendAgain' | 'cannotSend';
  /** The instant it was first sent. */
  sentAt: string;
}

interface HeldState<Command> {
  /** Null when nothing is kept in the browser: the screen named no place, or nobody is signed in. */
  placeKey: string | null;
  held: KeptCommand<Command> | null;
  /** What the browser had kept when the place was last read. */
  found: KeptCommand<Command> | null;
}

function openPlace<Command>(
  placeKey: string | null,
  schema: z.ZodType<Command> | undefined,
): HeldState<Command> {
  const found =
    placeKey === null || schema === undefined
      ? null
      : readKeptCommand(placeKey, schema, new Date());
  return { placeKey, held: found !== null && found.command !== null ? found : null, found };
}

function offerOf(found: KeptCommand<unknown> | null): HeldCommandOffer | null {
  return found === null
    ? null
    : { kind: found.command === null ? 'cannotSend' : 'sendAgain', sentAt: found.sentAt };
}

/** The sign-in page replaces the screen, so the words depend on what the browser could keep. */
function signedOutWords(kept: KeptCommand<unknown> | null): MessageKey {
  if (kept === null) {
    return 'floor.receive.action.signedOut';
  }
  return kept.entryKey === null ? 'floor.receive.action.signedOutUnknown' : 'form.held.signedOut';
}

/** The browser asks before it reloads or closes the page. */
function useLeaveWarning(isUnknown: boolean) {
  useEffect(() => {
    if (!isUnknown) {
      return;
    }
    const askFirst = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', askFirst);
    return () => window.removeEventListener('beforeunload', askFirst);
  }, [isUnknown]);
}

/** The held command of the place that is open, and how it is kept and let go. */
function useHeldState<Command>(commandPlace: CommandPlace<Command> | undefined) {
  const owner = useCommandOwner();
  const placeKey = owner && commandPlace ? placeKeyOf(owner, commandPlace.place) : null;
  const [state, setState] = useState(() => openPlace(placeKey, commandPlace?.schema));
  if (state.placeKey !== placeKey) {
    setState(openPlace(placeKey, commandPlace?.schema));
  }

  /** The screen may have moved to another record since the send: its state is then left alone. */
  function changeHere(change: (now: HeldState<Command>) => HeldState<Command>) {
    setState((now) => (now.placeKey === placeKey ? change(now) : now));
  }

  return {
    ...state,
    keep: (command: Command): KeptCommand<Command> => {
      const now = new Date();
      return placeKey === null
        ? { entryKey: null, sentAt: now.toISOString(), command }
        : keepCommand(placeKey, command, now);
    },
    hold: (kept: KeptCommand<Command>) => changeHere((now) => ({ ...now, held: kept })),
    letGo: (kept: KeptCommand<Command>) => {
      if (kept.entryKey !== null) {
        deleteKeptCommand(kept.entryKey);
      }
      // Another command may be kept at the place, such as one of another tab: it is offered next.
      changeHere((now) =>
        now.found?.entryKey === kept.entryKey
          ? openPlace(placeKey, commandPlace?.schema)
          : { ...now, held: null },
      );
    },
  };
}

/**
 * Keeps a command whose outcome is not known, so that the next press sends the same one again:
 * its id and its whole body, business date included. While `held` is set the form is locked and
 * the caller sends `held` instead of building a new command. An answer that settles the command,
 * accepted, refused or saved by an earlier send, lets it go.
 *
 * With a `commandPlace` the command also outlives the screen: it is kept in the browser from before
 * the send until it is judged, for the signed-in person only. The next time that person opens the
 * place it is `held` again and `offer` says so. The screen shows the offer with
 * `HeldCommandNotice`; nothing is sent until the person asks.
 */
export function useHeldCommand<Command extends object>(commandPlace?: CommandPlace<Command>) {
  const t = useMessages();
  const { held: kept, found, keep, hold, letGo } = useHeldState(commandPlace);
  const [isSending, setIsSending] = useState(false);
  useLeaveWarning(isSending || kept !== null);

  async function send<Result>(
    command: Command,
    post: (command: Command) => Promise<Result>,
  ): Promise<Result> {
    const sentBefore = kept?.command === command ? kept : null;
    // Kept before the send: a page closed while the answer is on its way loses the answer too.
    const sent = sentBefore ?? keep(command);
    setIsSending(true);
    try {
      const result = await post(command);
      letGo(sent);
      return result;
    } catch (error) {
      const outcome = outcomeOf(error);
      if (outcome === 'unknown') {
        hold(sent);
      } else if (outcome !== 'notJudged' || sentBefore === null) {
        letGo(sent);
      }
      throw error;
    } finally {
      setIsSending(false);
    }
  }

  /** Drops the offered command without sending it: the person has checked whether it was saved. */
  function dropOffer() {
    if (found !== null) {
      letGo(found);
    }
  }

  /** What to tell the person after a send that was not refused. A refusal has the server's words. */
  function notJudgedWords(error: unknown): string {
    if (outcomeOf(error) === 'alreadySaved') {
      return t('form.held.alreadySaved');
    }
    if (outcomeOf(error) !== 'notJudged' || !(error instanceof Error)) {
      return t('floor.receive.action.unknown');
    }
    if (isSignedOut(error)) {
      return t(signedOutWords(kept));
    }
    // A command held before this send is still unknown, whatever turned this send away.
    return kept === null ? error.message : `${error.message} ${t('floor.receive.action.unknown')}`;
  }

  return { held: kept?.command ?? null, offer: offerOf(found), send, dropOffer, notJudgedWords };
}
