import { inventoryCommandErrors, stockStatuses } from '@loomtiq/contracts';
import type { PlaceResult, SourceDocument } from '@loomtiq/contracts';
import type { CommandSession } from '@loomtiq/write';
import { z } from 'zod';
import { locationTypeSchema } from '../domain/location-type';
import {
  checkMovementLine,
  coreMovementTypes,
  type MovementType,
} from '../domain/movement-type';
import { findLocation } from '../infra/location-repository';
import {
  baseQuantityForMove,
  moveBalances,
  storeMoveLedger,
} from './move-stock';
import type { InventoryPorts } from './ports';

const LOCATION_NOT_FOUND = 'The location was not found in this branch.';
const LOCATION_INACTIVE = 'The location is inactive. Choose an active one.';
const SAME_LOCATION = 'The from and to locations must differ.';

export interface PlacementContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** Shared body for put-away, transfer, issue to production and return from production. */
export interface PlacementCommand {
  readonly commandId: string;
  readonly businessDate: string;
  readonly note?: string;
  readonly sourceDocument?: SourceDocument | null;
  readonly lines: readonly {
    readonly stockKeyId: string;
    readonly quantity: { readonly value: string; readonly unit: string };
    readonly toLocationId: string;
  }[];
}

function movementTypeOf(key: string): MovementType {
  const found = coreMovementTypes.find((type) => type.key === key);
  if (!found) {
    throw new Error(`The core movement types have no "${key}" type.`);
  }
  return found;
}

  field: string,
  problem: { problem: string; value: string },
): never {
}

  }
  if (!toPlace.active) {
  }
  }
  const fromStatus = z.enum(stockStatuses).parse(key.status);
  const [problem] = checkMovementLine(type, {
    from: {
      locationId: fromPlace.id,
      locationType: locationTypeSchema.parse(fromPlace.locationType),
      status: fromStatus,
    },
    to: {
      locationId: toPlace.id,
      locationType: locationTypeSchema.parse(toPlace.locationType),
      status: fromStatus,
    },
    reasonCode: null,
    sourceDocumentType: input.sourceDocument?.type ?? null,
  });
  if (problem) {
    const problemField =
      problem.problem === 'status_not_allowed' ? `${field}.stockKeyId` : `${field}.toLocationId`;
  }
  const base = await baseQuantityForMove(tx, context.ports, {
    quantity: line.quantity,
    item,
    field,
  });
  return {
    index,
    quantity: line.quantity,
    base,
    fromStockKeyId: key.id,
  };
}

/** Moves stock between physical places: keys, then balances, then the ledger, in one transaction. */
export async function postPlacement(
  session: CommandSession<PlacementCommand>,
  context: PlacementContext,
  movementTypeKey: string,
): Promise<PlaceResult> {
  const type = movementTypeOf(movementTypeKey);
  for (const [index, line] of session.input.lines.entries()) {
  }
  await moveBalances(session, context.branchId, prepared);
  const source = session.input.sourceDocument ?? null;
  });
  return {
    commandId: session.input.commandId,
    movementId: stored.movementId,
    lineIds: stored.lineIds,
    lines: stored.lines,
  };
}
