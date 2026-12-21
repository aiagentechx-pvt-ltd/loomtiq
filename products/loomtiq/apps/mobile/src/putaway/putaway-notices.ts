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

/** A refusal shows the server's own text; no right to put away has its words, anything else is a failed send. */
export function sendFailureNotice(error: unknown): Notice {
  if (error instanceof FieldApiError && error.kind === FieldApiErrorKind.refused) {
    return { kind: 'refusal', message: error.message };
  }
  const forbidden = error instanceof FieldApiError && error.kind === FieldApiErrorKind.forbidden;
  return wordsNotice(forbidden ? 'floor.putaway.forbidden' : 'floor.putaway.sendFailed');
}
