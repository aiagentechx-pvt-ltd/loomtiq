import {
  sendFailureWith,
  wordsNotice,
  type Notice,
  type SendFailure,
} from '../commands/send-failure';
import { noticeForFailure } from '../scan/scan-handling';

export { wordsNotice, type Notice };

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

const PUTAWAY_WORDS = {
  forbidden: 'floor.putaway.forbidden',
  signedOut: 'floor.putaway.signedOut',
  unknown: 'floor.putaway.sendFailed',
} as const;

/** What a failed send says about the put-away: the shared outcomes, in the put-away's words. */
export function sendFailure(error: unknown): SendFailure {
  return sendFailureWith(error, PUTAWAY_WORDS);
}
