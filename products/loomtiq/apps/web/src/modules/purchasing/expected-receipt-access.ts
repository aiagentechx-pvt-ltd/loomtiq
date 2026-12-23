import type { MenuResponse } from '../../session/menu';
import { allows } from '../registry';

/**
 * Entering an expected receipt saves it and then submits it, under two permissions. With only the
 * first, the receipt would stay a draft that the inbound board does not list.
 */
export function canEnterExpectedReceipt(menu: MenuResponse | null): boolean {
  return (
    allows(menu, 'purchasing.expected-receipt.save') &&
    allows(menu, 'purchasing.expected-receipt.edit')
  );
}

/** Replacing a receipt voids it and then enters another, so it needs the rights of both. */
export function canReplaceExpectedReceipt(menu: MenuResponse | null): boolean {
  return canEnterExpectedReceipt(menu) && allows(menu, 'purchasing.expected-receipt.cancel');
}
