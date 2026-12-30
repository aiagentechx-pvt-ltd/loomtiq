import { inventoryCommandErrors } from '@loomtiq/contracts';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';

/** What the screen tells the worker after a scan or a send: a catalogue line, or the server's refusal. */
export type Notice = WordsNotice | { kind: 'refusal'; message: string };

export interface WordsNotice {
  kind: 'words';
  key: MessageKey;
  values?: MessageValues;
}

export function wordsNotice(key: MessageKey, values?: MessageValues): WordsNotice {
  return { kind: 'words', key, values };
}

/**
 * What a failed send says about the command itself:
 * - `alreadySaved`: an earlier send with this command id was saved, so nothing is left to send;
 * - `refused`: the server judged this command and did not apply it, nor any earlier send of it;
 * - `notJudged`: it was turned away before it was judged (no right, sign-in ended), so an earlier
 *   send of the same command may still have been applied;
 * - `unknown`: this send may have been applied.
 */
export type SendOutcome = 'alreadySaved' | 'refused' | 'notJudged' | 'unknown';

/** What a failed send tells the worker, and what it says about the command. */
export interface SendFailure {
  notice: Notice;
  outcome: SendOutcome;
}

/** The words of one screen for the failures the server does not explain itself. */
export interface SendWords {
  forbidden: MessageKey;
  signedOut: MessageKey;
  unknown: MessageKey;
  /** The server's sentence at the field names what was refused, such as the unit: show that one. */
  showsRefusedValue?: boolean;
  /** This screen's words for refusals it knows, by the server's code. */
  refusals?: Readonly<Partial<Record<string, MessageKey>>>;
}

const HTTP_BAD_REQUEST = 400;
/** The server's code for a command id that it has already saved. */
const ALREADY_SAVED_CODE = inventoryCommandErrors.idempotencyConflict.code;

const fieldSentence = (error: FieldApiError): string => error.fieldMessage ?? error.message;

/** The server's refusal sentence: a 400 carries it in its first field, the general text is in `message`. */
const refusalSentence = (error: FieldApiError): string =>
  error.status === HTTP_BAD_REQUEST ? fieldSentence(error) : error.message;

const knownRefusal = (error: FieldApiError, words: SendWords): MessageKey | undefined =>
  error.code === undefined ? undefined : words.refusals?.[error.code];

function refusalNotice(error: FieldApiError, words: SendWords): Notice {
  const known = knownRefusal(error, words);
  if (known !== undefined) return wordsNotice(known);
  const message = words.showsRefusedValue ? fieldSentence(error) : refusalSentence(error);
  return { kind: 'refusal', message };
}

/**
 * A command that was already saved has the same words on every screen. A refusal shows the server's
 * own text. No right, and a sign-in that ended, have the screen's words.
 * Anything else (no network, a 500, a reply that is not the result) leaves the outcome unknown.
 */
export function sendFailureWith(error: unknown, words: SendWords): SendFailure {
  if (error instanceof FieldApiError) {
    if (error.code === ALREADY_SAVED_CODE) {
      return { notice: wordsNotice('floor.send.alreadySaved'), outcome: 'alreadySaved' };
    }
    // A 404 is a judgement only with a code this screen knows: a wrong address answers 404 too.
    const isKnownMissing =
      error.kind === FieldApiErrorKind.notFound && knownRefusal(error, words) !== undefined;
    if (error.kind === FieldApiErrorKind.refused || isKnownMissing) {
      return { notice: refusalNotice(error, words), outcome: 'refused' };
    }
    if (error.kind === FieldApiErrorKind.forbidden) {
      return { notice: wordsNotice(words.forbidden), outcome: 'notJudged' };
    }
    if (error.kind === FieldApiErrorKind.signedOut) {
      return { notice: wordsNotice(words.signedOut), outcome: 'notJudged' };
    }
  }
  return { notice: wordsNotice(words.unknown), outcome: 'unknown' };
}
