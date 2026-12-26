import type { ProductionReportCommand } from '@loomtiq/contracts';
import type { CommandSession } from '@loomtiq/write';
import type { HandlingUnitType } from '../domain/tracking-pack';
import { findTrackingDimensionsForItems } from '../infra/tracking-policy-repository';
import { todayReaderOf } from './branch-today';
import { refuseMovesIntoUnitsElsewhereOrFull, type UnitTrees } from './handling-unit-contents';
import type { PreparedInboundLine } from './create-stock';
import {
  resolveInboundUnits,
  type LineUnit,
  type ResolvedInboundUnits,
} from './inbound-handling-units';
import { resolveInboundLots, type ResolvedInboundLots } from './inbound-lots';
import { refuseTooManyDecimals, type EntryCheck } from './line-support';
import type { PreparedMove } from './move-stock';
import type { InventoryPorts } from './ports';
import type { PostingLookups } from './posting-lookups';

/** The branch the units belong to, and the pack the host wired. */
interface ProductionUnitContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** The command array a refused lot or unit is named in. */
export const PRODUCED_FIELD = 'produced';

/**
 * Checks the tracking flags of the produced items, read once, and finds or makes the lots and
 * the units their lines name: lots first, as a receipt does. Lot ids and units are one (or null)
 * per produced line, in line order.
 */
export async function resolveProducedLotsAndUnits(
  session: CommandSession<ProductionReportCommand>,
  context: ProductionUnitContext,
): Promise<ResolvedInboundLots & ResolvedInboundUnits> {
  const { tx, stamp, input } = session;
  const tracking = {
    definitions: context.ports.trackingDefinitions(),
    policies: await findTrackingDimensionsForItems(
      tx,
      input.produced.map((line) => line.itemId),
    ),
  };
  const lineSession = { tx, stamp, linesField: PRODUCED_FIELD };
  const lots = await resolveInboundLots(
    { ...lineSession, inflow: { kind: 'production' }, readToday: todayReaderOf(session, context) },
    tracking,
    input.produced,
  );
  const unitSession = { ...lineSession, branchId: context.branchId };
  const units = await resolveInboundUnits(unitSession, tracking, input.produced);
  return { ...lots, ...units };
}

/** The ids of the units produced lines name, each once, for `lockAndReadUnitContents`. */
export function namedUnitIds(units: readonly LineUnit[]): string[] {
  return [...new Set(units.flatMap((unit) => (unit === null ? [] : [unit.id])))];
}

/**
 * After the units are locked and the keys interned, before balances: a produced line's unit
 * must sit at the line's place and have room for the new key. A consumed key this report empties
 * does not hold a unit in place or take room.
 */
export function refuseProducedIntoUnitsElsewhereOrFull(
  trees: UnitTrees,
  prepared: {
    readonly consumed: readonly PreparedMove[];
    readonly produced: readonly PreparedInboundLine[];
  },
  placed: {
    readonly consumptionLocationId: string;
    readonly handlingUnitTypes: readonly HandlingUnitType[];
  },
): void {
  const consumedMoves = prepared.consumed.map((move) => ({
    index: move.index,
    fromStockKeyId: move.fromStockKeyId,
    toStockKeyId: move.toStockKeyId,
    toHandlingUnitId: null,
    toLocationId: placed.consumptionLocationId,
    baseQuantity: move.base.baseQuantity.value,
  }));
  const producedMoves = prepared.produced.map((line, producedIndex) => ({
    index: prepared.consumed.length + producedIndex,
    fromStockKeyId: line.fromStockKeyId,
    toStockKeyId: line.toStockKeyId,
    toHandlingUnitId: line.toDimensions.handlingUnitId,
    toLocationId: line.toDimensions.locationId,
    baseQuantity: line.base.baseQuantity.value,
    refusedField: `produced.${producedIndex}.handlingUnit`,
  }));
  refuseMovesIntoUnitsElsewhereOrFull(
    trees,
    [...consumedMoves, ...producedMoves],
    placed.handlingUnitTypes,
  );
}

/** Refuses a consumed or produced quantity with more decimals than its unit allows. */
export function refuseTooPreciseProduction(
  session: Pick<CommandSession<ProductionReportCommand>, 'tx' | 'scope' | 'input'>,
  context: Pick<EntryCheck, 'ports' | 'branchId'>,
  lookups: PostingLookups,
): Promise<void> {
  const { consumed, produced } = session.input;
  return refuseTooManyDecimals(session, { ...context, unitCodes: lookups.unitCodes }, [
    ...consumed.map((line, index) => ({
      field: `consumed.${index}`,
      quantity: line.quantity,
      item: lookups.itemOfKey(line.stockKeyId),
      takenFromKeyId: line.stockKeyId,
    })),
    ...produced.map((line, index) => ({
      field: `produced.${index}`,
      quantity: line.quantity,
      item: lookups.itemOf(line.itemId),
    })),
  ]);
}
