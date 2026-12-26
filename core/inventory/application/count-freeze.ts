import { stockCountErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findFreezingCountsOfStockKeys } from '../infra/count-freeze-queries';
import { refuseWith } from './line-support';

export interface FreezeCheckLine {
  readonly index: number;
  readonly stockKeyIds: readonly string[];
  /** Field named on stock_frozen_by_count; defaults to `lines.${index}.stockKeyId`. */
  readonly refusedField?: string | undefined;
}

export function freezeLinesOfMoves(
  prepared: readonly {
    index: number;
    fromStockKeyId: string;
    toStockKeyId: string;
    stockKeyField?: string;
  }[],
): FreezeCheckLine[] {
  return prepared.map((move) => ({
    index: move.index,
    stockKeyIds: [move.fromStockKeyId, move.toStockKeyId],
    refusedField: move.stockKeyField,
  }));
}

export function freezeLinesOfInbound(
  prepared: readonly { fromStockKeyId: string; toStockKeyId: string }[],
): FreezeCheckLine[] {
  return prepared.map((entry, index) => ({
    index,
    stockKeyIds: [entry.fromStockKeyId, entry.toStockKeyId],
  }));
}

/** Refuses a movement whose from or to key sits on a frozen place. One read, no lock. */
export async function assertStockNotFrozen(
  tx: AppDatabase,
  lines: readonly FreezeCheckLine[],
): Promise<void> {
  const stockKeyIds = [...new Set(lines.flatMap((line) => [...line.stockKeyIds]))];
  if (stockKeyIds.length === 0) {
    return;
  }
  const frozenKeys = await findFreezingCountsOfStockKeys(tx, stockKeyIds);
  if (frozenKeys.length === 0) {
    return;
  }
  const frozenByKeyId = new Map(frozenKeys.map((frozen) => [frozen.stockKeyId, frozen]));
  for (const line of lines) {
    for (const stockKeyId of line.stockKeyIds) {
      const frozen = frozenByKeyId.get(stockKeyId);
      if (!frozen) {
        continue;
      }
      return refuseWith(
        stockCountErrors.stockFrozen,
        line.refusedField ?? `lines.${line.index}.stockKeyId`,
        `count ${frozen.countNumber} freezes place ${frozen.placeCode}`,
      );
    }
  }
}
