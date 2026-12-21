import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';
import { noticeForFailure } from '../scan/scan-handling';

/** What the screen tells the worker after a scan or a send: a catalogue line, or the server's refusal. */
export type Notice =
  { kind: 'words'; key: MessageKey; values?: MessageValues } | { kind: 'refusal'; message: string };

export function wordsNotice(key: MessageKey, values?: MessageValues): Notice {
  return { kind: 'words', key, values };
}

/** Why a scan call failed: no network, no right to look up stock, or anything else. */
export function scanFailureNotice(error: unknown): Notice {
  switch (noticeForFailure(error).kind) {
    case 'unavailable':
      return wordsNotice('floor.off.needsNetwork');
    case 'forbidden':
      return wordsNotice('floor.home.scanForbidden');
    default:
      return wordsNotice('floor.home.scanFailed');
  }
}

/** Why a scan was turned down: it is another unit, or it is not exactly one bin. */
export function scanRefusalNotice(reason: 'wrongUnit' | 'notOneBin', unitCode: string): Notice {
  return reason === 'wrongUnit'
    ? wordsNotice('floor.putaway.wrongUnit', { code: unitCode })
    : wordsNotice('floor.putaway.notOneBin');
}

/**
 * What a failed send says about the put-away itself:
 * - `refused`: the server judged this command and did not apply it, nor any earlier send of it;
 * - `notJudged`: it was turned away before it was judged (no right, sign-in ended), so an earlier
 *   send of the same command may still have been applied;
 * - `unknown`: this send may have been applied.
 */
export type SendOutcome = 'refused' | 'notJudged' | 'unknown';

/** What a failed send tells the worker, and what it says about the put-away. */
export interface SendFailure {
  notice: Notice;
  outcome: SendOutcome;
}

const HTTP_BAD_REQUEST = 400;

/** The server's refusal sentence: a 400 carries it in its first field, the general text is in `message`. */
function refusalSentence(error: FieldApiError): string {
  return error.status === HTTP_BAD_REQUEST ? (error.fieldMessage ?? error.message) : error.message;
}

/**
 * A refusal shows the server's own text. No right to put away, and a sign-in that ended, have their
 * words. Anything else (no network, a 500, a reply that is not the result) leaves the outcome unknown.
 */
export function sendFailure(error: unknown): SendFailure {
  if (error instanceof FieldApiError) {
    if (error.kind === FieldApiErrorKind.refused) {
      return { notice: { kind: 'refusal', message: refusalSentence(error) }, outcome: 'refused' };
    }
    if (error.kind === FieldApiErrorKind.forbidden) {
      return { notice: wordsNotice('floor.putaway.forbidden'), outcome: 'notJudged' };
    }
    if (error.kind === FieldApiErrorKind.signedOut) {
      return { notice: wordsNotice('floor.putaway.signedOut'), outcome: 'notJudged' };
    }
  }
  return { notice: wordsNotice('floor.putaway.sendFailed'), outcome: 'unknown' };
}
