import { qualityDecisionErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findWaitingQuantities } from '../infra/disposition-repository';
import { DecisionRefusal } from './decision-refusal';
import type { HeldStock } from './disposition-support';
import type { QualityPorts } from './ports';

/** What a decision or a move took off its stock keys, and the field a refusal is shown on. */
interface MovedStock {
  readonly branchId: string;
  readonly moved: readonly HeldStock[];
  readonly field: string;
}

/**
 * Refuses to leave stock on hold that no open request covers, for example after a count raised it:
 * nobody would be asked to free that rest. Call it once the requests are marked decided or moved,
 * so they no longer wait on the key. The refusal undoes the movement with the rest of the command.
 */
export async function refuseUncoveredStock(
  tx: AppDatabase,
  ports: Pick<QualityPorts, 'findUncoveredStock'>,
  { branchId, moved, field }: MovedStock,
): Promise<void> {
  if (moved.length === 0) {
    return;
  }
  const stockKeyIds = [...new Set(moved.map((line) => line.stockKeyId))];
  const waiting = await findWaitingQuantities(tx, { branchId, stockKeyIds });
  const [uncovered] = await ports.findUncoveredStock(
    tx,
    branchId,
    stockKeyIds.map((stockKeyId) => ({
      stockKeyId,
      moved: moved.filter((line) => line.stockKeyId === stockKeyId).map((line) => line.quantity),
      waiting: waiting
        .filter((request) => request.stockKeyId === stockKeyId)
        .map(({ value, unit }) => ({ value, unit })),
    })),
  );
  if (uncovered === undefined) {
    return;
  }
  const { held, covered } = uncovered;
  const unitOrLotCode = moved.find(
    (line) => line.stockKeyId === uncovered.stockKeyId,
  )?.handlingUnitCode;
  // Quantities only: the catalogue sentence labels them (on hold / requested) in the reader's language.
  throw new DecisionRefusal(qualityDecisionErrors.heldStockNotCovered, field, [
    `${unitOrLotCode ?? uncovered.stockKeyId}: ${held.value} ${held.unit} / ${covered.value} ${covered.unit}`,
  ]);
}
