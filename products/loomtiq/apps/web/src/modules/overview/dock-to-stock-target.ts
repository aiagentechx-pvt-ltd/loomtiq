import type { Translate } from './measure-tile';

/** The product's default, decided in #1382. No tenant or branch can set its own yet. */
export const DOCK_TO_STOCK_TARGET_HOURS = '24';

/** "Target 24 h", the same words on the tile and on the trend. */
export function dockToStockTargetText(t: Translate): string {
  return t('overview.executive.dockToStockTarget', { hours: DOCK_TO_STOCK_TARGET_HOURS });
}
