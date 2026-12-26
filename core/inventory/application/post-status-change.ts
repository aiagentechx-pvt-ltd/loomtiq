import {
  inventoryCommandErrors,
  stockStatuses,
  type ChangeStatusCommand,
  type MovementResult,
} from '@loomtiq/contracts';
import { type CommandSession } from '@loomtiq/write';
import { z } from 'zod';
import { locationTypeSchema } from '../domain/location-type';
import { AWAITING_QC } from '../domain/receipt-status';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import { ownerKindSchema } from '../domain/stock-key';
import { findKeysMovedByDisposition } from '../infra/ledger-queries';
import { type StockKeyRecord } from '../infra/stock-key-repository';
import {
  handlingUnitOfKey,
  lockAndReadUnitContents,
  refuseMovesIntoFullUnits,
} from './handling-unit-contents';
import {
  baseQuantityOf,
  refuse,
  quantitiesTakenFrom,
  refuseTooManyDecimals,
  refuseWith,
} from './line-support';
import {
  finishMoveLines,
  moveBalances,
  storeMoveLedger,
  type LedgerMovementFields,
  type MoveLineDraft,
  type MoveSession,
  type PreparedMove,
  type StoredMovement,
} from './move-stock';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';

type StatusLine = ChangeStatusCommand['lines'][number];

/** What a status change turns stock into. */
export type StatusTarget = Pick<StatusLine, 'toStatus' | 'toStatusReason'>;

const STATUS_CHANGE_KEY = 'status_change';

export interface StatusChangeContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
  /** Set only by a caller that sends stored quantities; never read from a command body. */
  readonly quantitiesAlreadyChecked?: true;
  /** Set only by the host port that runs quality's own decision nested; never from a command body. */
  readonly releaseAlreadyDecided?: true;
}

function statusChangeType(): MovementType {
  const found = coreMovementTypes.find((type) => type.key === STATUS_CHANGE_KEY);
  if (!found) {
    throw new Error(`The core movement types have no "${STATUS_CHANGE_KEY}" type.`);
  }
  return found;
}

/** The dimensions that identify a stock key, with the new status in place of the old. */
export function dimensionsWithStatus(key: StockKeyRecord, line: StatusTarget) {
  return {
    branchId: key.branchId,
    itemId: key.itemId,
    variantId: key.variantId,
    locationId: key.locationId,
    lotId: key.lotId,
    serialId: key.serialId,
    handlingUnitId: key.handlingUnitId,
    segmentId: key.segmentId,
    status: line.toStatus,
    statusReason: line.toStatusReason,
    ownerKind: ownerKindSchema.parse(key.ownerKind),
    ownerPartyId: key.ownerPartyId,
  };
}

/**
 * Held stock leaves `awaiting_qc` only on a disposition that quality confirms releases that key.
 * One port call and one ledger read for all held keys; the first key left out, or already moved
 * by that disposition, is refused. Skipped without the port and
 * for quality's own nested decision.
 */
async function refuseUnconfirmedReleases(
  session: CommandSession<ChangeStatusCommand>,
  context: StatusChangeContext,
  lookups: PostingLookups,
): Promise<void> {
  const { dispositionId, lines } = session.input;
  const { confirmRelease } = context.ports;
  if (!confirmRelease || context.releaseAlreadyDecided === true || dispositionId === null) {
    return;
  }
  const held = lines.flatMap((line, index) => {
    const { key } = lookups.stockKeyWithPlace({
      branchId: context.branchId,
      stockKeyId: line.stockKeyId,
      field: `lines.${index}`,
    });
    return key.statusReason === AWAITING_QC
      ? [{ field: `lines.${index}.stockKeyId`, stockKeyId: key.id }]
      : [];
  });
  if (held.length === 0) {
    return;
  }
  const released = new Set(
    await confirmRelease(session.tx, {
      branchId: context.branchId,
      dispositionId,
      stockKeyIds: held.map((line) => line.stockKeyId),
    }),
  );
  const alreadyApplied = await findKeysMovedByDisposition(session.tx, {
    dispositionId,
    stockKeyIds: held.map((line) => line.stockKeyId),
  });
  // Quality applies every disposition itself, so a hand release never reuses one.
  const notReleased = held.find(
    (line) => !released.has(line.stockKeyId) || alreadyApplied.has(line.stockKeyId),
  );
  if (notReleased) {
    refuseWith(
      inventoryCommandErrors.dispositionRequired,
      notReleased.field,
      notReleased.stockKeyId,
    );
  }
}

/** Refuses a change the movement type does not allow for this stock, at this place, or without a reason. */
export function refuseDisallowedStatusChange(
  { key, place }: Pick<ReturnType<PostingLookups['stockKeyWithPlace']>, 'key' | 'place'>,
  change: {
    readonly toStatus: StatusLine['toStatus'];
    readonly reasonCode: string;
    readonly field: string;
  },
): void {
  const at = {
    locationId: place.id,
    locationType: locationTypeSchema.parse(place.locationType),
  };
  const [problem] = checkMovementLine(statusChangeType(), {
    from: { ...at, status: z.enum(stockStatuses).parse(key.status) },
    to: { ...at, status: change.toStatus },
    reasonCode: change.reasonCode,
    sourceDocumentType: null,
  });
  if (problem) {
    refuse(change.field, problem.problem, problem.value);
  }
}

function prepareChange(
  session: CommandSession<ChangeStatusCommand>,
  context: StatusChangeContext,
  placed: { line: StatusLine; index: number; lookups: PostingLookups },
): MoveLineDraft {
  const { line, index, lookups } = placed;
  const field = `lines.${index}`;
  const { input } = session;
  const { key, item, place } = lookups.stockKeyWithPlace({
    branchId: context.branchId,
    stockKeyId: line.stockKeyId,
    field,
  });
  refuseDisallowedStatusChange(
    { key, place },
    { toStatus: line.toStatus, reasonCode: input.reasonCode, field: `${field}.toStatus` },
  );
  if (key.statusReason === AWAITING_QC && input.dispositionId === null) {
    return refuseWith(
      inventoryCommandErrors.dispositionRequired,
      `${field}.stockKeyId`,
      line.stockKeyId,
    );
  }
  const base = baseQuantityOf(lookups.unitCodes, {
    quantity: line.quantity,
    item,
    field,
  });
  return {
    index,
    quantity: line.quantity,
    base,
    fromStockKeyId: key.id,
    toDimensions: dimensionsWithStatus(key, line),
  };
}

/** Moves balances and writes the ledger of a status change, of stock lines or of whole units. */
export async function storeStatusChange(
  session: MoveSession,
  change: {
    readonly branchId: string;
    readonly prepared: readonly PreparedMove[];
    readonly fields: Pick<
      LedgerMovementFields,
      'commandId' | 'businessDate' | 'reasonCode' | 'note' | 'dispositionId'
    >;
  },
): Promise<StoredMovement> {
  const { branchId, prepared, fields } = change;
  await moveBalances(session, branchId, prepared);
  return storeMoveLedger(session, {
    branchId,
    prepared,
    fields: {
      ...fields,
      movementType: STATUS_CHANGE_KEY,
      sourceDocumentType: null,
      sourceDocumentId: null,
      sourceDocumentCode: null,
    },
  });
}

/**
 * Changes the status of stock in place: units, keys, balances, then the ledger, in one
 * transaction. A to-key new to its unit must fit it (ADR-0028 D6).
 */
export async function postStatusChange(
  session: CommandSession<ChangeStatusCommand>,
  context: StatusChangeContext,
): Promise<MovementResult> {
  const { lines } = session.input;
  const lookups = await loadPostingLookups(session.tx, context.ports, {
    stockKeyIds: lines.map((line) => line.stockKeyId),
    itemIds: [],
    locationIds: [],
  });
  if (context.quantitiesAlreadyChecked !== true) {
    await refuseTooManyDecimals(
      session,
      { ...context, unitCodes: lookups.unitCodes },
      quantitiesTakenFrom(lines, lookups),
    );
  }
  await refuseUnconfirmedReleases(session, context, lookups);
  const drafts = lines.map((line, index) =>
    prepareChange(session, context, { line, index, lookups }),
  );
  const trees = await lockAndReadUnitContents(
    session.tx,
    drafts.flatMap(({ toDimensions }) => toDimensions.handlingUnitId ?? []),
  );
  const prepared = await finishMoveLines(session, drafts);
  refuseMovesIntoFullUnits(
    trees,
    prepared.map((move) => ({
      index: move.index,
      fromStockKeyId: move.fromStockKeyId,
      toStockKeyId: move.toStockKeyId,
      // The status changes in place: the to-key keeps the from-key's unit.
      toHandlingUnitId: handlingUnitOfKey(lookups, move.fromStockKeyId),
      baseQuantity: move.base.baseQuantity.value,
    })),
    context.ports.trackingDefinitions().handlingUnitTypes,
  );
  const { commandId, businessDate, reasonCode, note, dispositionId } = session.input;
  const stored = await storeStatusChange(session, {
    branchId: context.branchId,
    prepared,
    fields: { commandId, businessDate, reasonCode, note: note ?? null, dispositionId },
  });
  return {
    commandId,
    movementId: stored.movementId,
    lineIds: stored.lineIds,
  };
}
