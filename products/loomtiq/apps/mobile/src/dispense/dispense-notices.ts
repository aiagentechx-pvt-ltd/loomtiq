import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';
import {
  sendFailureWith,
  wordsNotice,
  type Notice,
  type SendFailure,
} from '../commands/send-failure';
import { scanFailureNotice } from '../putaway/putaway-notices';
import type { StockScan } from './dispense-reads';

/** Why the order could not be read. */
export const orderFailureNotice = (error: unknown): Notice =>
  error instanceof FieldApiError && error.kind === FieldApiErrorKind.forbidden
    ? wordsNotice('production.dispense.orderForbidden')
    : scanFailureNotice(error);

const REFUSED_SCAN_WORDS = {
  unknown: 'floor.home.noMatch',
  otherItem: 'production.dispense.otherItem',
  nothingLeft: 'production.dispense.nothingLeft',
} as const;

/** Why a scan of stock was turned down. */
export const stockScanNotice = (kind: Exclude<StockScan['kind'], 'found'>, code: string): Notice =>
  wordsNotice(REFUSED_SCAN_WORDS[kind], { code });

/** What a failed send says about the dispensing: the shared outcomes, in its own words. */
export const dispenseFailure = (error: unknown): SendFailure =>
  sendFailureWith(error, {
    forbidden: 'production.dispense.forbidden',
    signedOut: 'production.dispense.signedOut',
    unknown: 'production.dispense.sendFailed',
  });
