import { qualityDecisionErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findWaitingQuantities } from '../infra/disposition-repository';
import { DecisionRefusal } from './decision-refusal';
import type { HeldStock } from './disposition-support';
import type { MovedStockKey, QualityPorts, MismatchedStockKey } from './ports';

/** What a decision or a move took off its stock keys, and the field a refusal is shown on. */
interface MovedStock {
  readonly branchId: string;
  readonly moved: readonly HeldStock[];
  readonly field: string;
}

/** The moved stock per key, with what the open requests still wait for there. */
async function movedKeysOf(
  tx: AppDatabase,
  { branchId, moved }: MovedStock,
): Promise<readonly MovedStockKey[]> {
  const stockKeyIds = [...new Set(moved.map((line) => line.stockKeyId))];
  const waiting = await findWaitingQuantities(tx, { branchId, stockKeyIds });
  return stockKeyIds.map((stockKeyId) => ({
    stockKeyId,
    moved: moved.filter((line) => line.stockKeyId === stockKeyId).map((line) => line.quantity),
    waiting: waiting
      .filter((request) => request.stockKeyId === stockKeyId)
      .map(({ value, unit }) => ({ value, unit })),
  }));
}

/** Quantities only: the catalogue sentence labels them (on hold / requested) in the reader's language. */
function differenceWords(moved: readonly HeldStock[], key: MismatchedStockKey): string {
  const { stockKeyId, held, covered } = key;
  const unitOrLotCode = moved.find((line) => line.stockKeyId === stockKeyId)?.handlingUnitCode;
  return `${unitOrLotCode ?? stockKeyId}: ${held.value} ${held.unit} / ${covered.value} ${covered.unit}`;
}

/**
 * Refuses to leave stock on hold that no open request covers, for example after a count raised it:
 * nobody would be asked to free that rest. Call it once the requests are marked decided or moved,
 * so they no longer wait on the key. The refusal undoes the movement with the rest of the command.
 */
export async function refuseUncoveredStock(
  tx: AppDatabase,
  ports: Pick<QualityPorts, 'findUncoveredStock'>,
  taken: MovedStock,
): Promise<void> {
  if (taken.moved.length === 0) {
    return;
  }
  const movedKeys = await movedKeysOf(tx, taken);
  const [uncovered] = await ports.findUncoveredStock(tx, taken.branchId, movedKeys);
  if (uncovered !== undefined) {
    throw new DecisionRefusal(qualityDecisionErrors.heldStockNotCovered, taken.field, [
      differenceWords(taken.moved, uncovered),
    ]);
  }
}

/**
 * Refuses to take stock that the other open requests on the key still wait for: after a count or a
 * transfer took some away, what is left may be the part another request failed. Call it for a release
 * or a move, once the requests are marked decided or moved. A rejection frees nothing, so it may go
 * ahead.
 */
export async function refuseShortStock(
  tx: AppDatabase,
  ports: Pick<QualityPorts, 'findShortStock'>,
  taken: MovedStock,
): Promise<void> {
  if (taken.moved.length === 0) {
    return;
  }
  const movedKeys = await movedKeysOf(tx, taken);
  const [short] = await ports.findShortStock(tx, taken.branchId, movedKeys);
  if (short !== undefined) {
    throw new DecisionRefusal(qualityDecisionErrors.heldStockShort, taken.field, [
      differenceWords(taken.moved, short),
    ]);
  }
}
