import { inventoryCommandErrors, stockStatuses } from '@loomtiq/contracts';
import type { MovementResult, SourceDocument } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { locationTypeSchema, type VirtualLocationType } from '../domain/location-type';
import {
  checkMovementLine,
  coreMovementTypes,
  type MovementType,
} from '../domain/movement-type';
import { ensureVirtualLocation } from '../infra/location-repository';
import { decreaseBalanceUnreserved, increaseBalance } from '../infra/posting.sql-escape';
import { refuse, refuseWith } from './line-support';
import type { PreparedMove } from './move-stock';
import {
  baseQuantityForMove,
  dimensionsWithLocation,
  loadStockKeyWithPlace,
  refuseInsufficientStock,
  storeMoveLedger,
  type MoveSession,
} from './move-stock';
import type { InventoryPorts } from './ports';

/** Shared body for scrap, general issue, ship and adjustment. */
export interface SinkCommand {
  readonly commandId: string;
  readonly businessDate: string;
  readonly note?: string;
  readonly reasonCode?: string;
  readonly sourceDocument?: SourceDocument | null;
  readonly lines: readonly {
    readonly stockKeyId: string;
    readonly quantity: { readonly value: string; readonly unit: string };
  }[];
}

export interface SinkContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** The virtual sink each outbound (or adjustment) type posts against. */
const sinkOfType: Record<string, VirtualLocationType> = {
  scrap: 'scrap',
  issue_general: 'consumption',
  ship: 'customer',
  adjustment: 'adjustment',
};

interface PreparedSinkMove extends PreparedMove {
  /** Only the physical key changes balance; the virtual side holds none. */
  readonly balance: 'decrease_from' | 'increase_to';
}

function movementTypeOf(key: string): MovementType {
  const found = coreMovementTypes.find((type) => type.key === key);
  if (!found) {
    throw new Error(`The core movement types have no "${key}" type.`);
  }
  return found;
}

function sinkTypeOf(movementTypeKey: string): VirtualLocationType {
  const sink = sinkOfType[movementTypeKey];
  if (!sink) {
    throw new Error(`Movement type "${movementTypeKey}" has no sink location.`);
  }
  return sink;
}

function absoluteQuantity(quantity: { value: string; unit: string }) {
  return { value: plainString(parseDecimal(quantity.value).abs()), unit: quantity.unit };
}

type SinkSession = MoveSession & { readonly input: SinkCommand };

async function prepareSinkLine(options: {
  session: SinkSession;
  context: SinkContext;
  type: MovementType;
  placed: {
    line: SinkCommand['lines'][number];
    index: number;
    sinkLocationId: string;
    sinkLocationType: VirtualLocationType;
  };
  const { session, context, type, placed } = options;
  const { line, index, sinkLocationId, sinkLocationType } = placed;
  const field = `lines.${index}`;
  const { key, item, place } = await loadStockKeyWithPlace(tx, {
    branchId: context.branchId,
    stockKeyId: line.stockKeyId,
    field,
  });
  const status = z.enum(stockStatuses).parse(key.status);
  const placeSide = {
    locationId: place.id,
    locationType: locationTypeSchema.parse(place.locationType),
    status,
  };
  const sinkSide = { locationId: sinkLocationId, locationType: sinkLocationType, status };
  const outbound = type.key !== 'adjustment' || parseDecimal(line.quantity.value).isNegative();
  const [problem] = checkMovementLine(type, {
    from: outbound ? placeSide : sinkSide,
    to: outbound ? sinkSide : placeSide,
    reasonCode: input.reasonCode ?? null,
    sourceDocumentType: input.sourceDocument?.type ?? null,
  });
  if (problem) {
    if (problem.problem === 'route_not_allowed') {
      return refuseWith(
        inventoryCommandErrors.routeNotAllowed,
        `${field}.stockKeyId`,
        problem.value,
      );
    }
    return refuse(`${field}.stockKeyId`, problem.problem, problem.value);
  }
  const quantity = absoluteQuantity(line.quantity);
  const base = await baseQuantityForMove(tx, context.ports, { quantity, item, field });
  return {
    index,
    quantity,
    base,
  };
}

/** Changes only the physical key's balance; the virtual sink never holds stock. */
async function applySinkBalances(
  session: MoveSession,
  branchId: string,
  prepared: readonly PreparedSinkMove[],
): Promise<void> {
  const common = {
    tenantId: session.stamp.tenantId,
    branchId,
    actorId: session.stamp.actorId,
    at: session.stamp.at,
  };
  const steps = [...prepared].sort((left, right) => {
    const leftKey = left.balance === 'decrease_from' ? left.fromStockKeyId : left.toStockKeyId;
    const rightKey = right.balance === 'decrease_from' ? right.fromStockKeyId : right.toStockKeyId;
    const byKey = leftKey.localeCompare(rightKey);
    return byKey !== 0 ? byKey : left.index - right.index;
  });
  for (const move of steps) {
    const qtyBase = move.base.baseQuantity.value;
    if (move.balance === 'increase_to') {
      await increaseBalance(session.tx, { ...common, stockKeyId: move.toStockKeyId, qtyBase });
    } else if (
      (await decreaseBalanceUnreserved(session.tx, {
        ...common,
        stockKeyId: move.fromStockKeyId,
        qtyBase,
      })) === null
    ) {
      await refuseInsufficientStock(session.tx, move);
    }
  }
}

/**
 * Posts stock to a virtual sink (or from adjustment): keys, then balances on the physical
 * side only, then the ledger, in one transaction.
 */
export async function postSinkMovement(
  session: SinkSession,
  context: SinkContext,
  options: { type: string; command: SinkCommand },
): Promise<MovementResult> {
  const type = movementTypeOf(options.type);
  const sinkLocationType = sinkTypeOf(options.type);
  const sinkLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: sinkLocationType,
  });
  for (const [index, line] of options.command.lines.entries()) {
      await prepareSinkLine({
        session,
        context,
        type,
        placed: { line, index, sinkLocationId, sinkLocationType },
      }),
    );
  }
  await applySinkBalances(session, context.branchId, prepared);
  const source = options.command.sourceDocument ?? null;
  const stored = await storeMoveLedger(session, {
    branchId: context.branchId,
    prepared,
    fields: {
      movementType: options.type,
      commandId: options.command.commandId,
      businessDate: options.command.businessDate,
      reasonCode: options.command.reasonCode ?? null,
      note: options.command.note ?? null,
      dispositionId: null,
      sourceDocumentType: source?.type ?? null,
      sourceDocumentId: source?.id ?? null,
      sourceDocumentCode: source?.code ?? null,
    },
  });
  return {
    commandId: options.command.commandId,
    movementId: stored.movementId,
    lineIds: stored.lineIds,
  };
}
