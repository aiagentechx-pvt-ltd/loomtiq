import type { ProductionReportCommand } from '@loomtiq/contracts';
import type { CommandSession } from '@loomtiq/write';
import type { HandlingUnitType } from '../domain/tracking-pack';
import { findTrackingDimensionsForItems } from '../infra/tracking-policy-repository';
import { refuseMovesIntoUnitsElsewhereOrFull, type UnitTrees } from './handling-unit-contents';
import type { PreparedInboundLine } from './create-stock';
import {
  resolveInboundUnits,
  type LineUnit,
  type ResolvedInboundUnits,
} from './inbound-handling-units';
import type { PreparedMove } from './move-stock';
import type { InventoryPorts } from './ports';

/** The branch units are found or made in, and the pack the host wired. */
interface ProductionUnitContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/**
 * Checks the tracking policy of every produced line and finds or makes the units they name in
 * the posting's branch. Returns one unit (or null) per produced line, in line order.
 */
export async function resolveProducedUnits(
  session: CommandSession<ProductionReportCommand>,
  context: ProductionUnitContext,
): Promise<ResolvedInboundUnits> {
  const { produced } = session.input;
  const tracking = {
    definitions: context.ports.trackingDefinitions(),
    policies: await findTrackingDimensionsForItems(
      session.tx,
      produced.map((line) => line.itemId),
    ),
  };
  const unitSession = {
    tx: session.tx,
    stamp: session.stamp,
    branchId: context.branchId,
    linesField: 'produced',
  };
  return resolveInboundUnits(unitSession, tracking, produced);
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
