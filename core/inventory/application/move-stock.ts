import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { addDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { type WriteStamp } from '@loomtiq/write';
import { type BaseQuantity } from '../domain/base-quantity';
import { ownerKindSchema, type StockKeyDimensions } from '../domain/stock-key';
import { readBalances } from '../infra/balance-repository';
import { insertMovement, insertMovementLines } from '../infra/ledger-repository';
import {
  decreaseBalanceUnreserved,
  increaseBalance,
  increaseBalances,
} from '../infra/posting.sql-escape';
import {
  internStockKeysInOrder,
  requireInternedKeyId,
  type StockKeyRecord,
} from '../infra/stock-key-repository';
import { assertStockNotFrozen, freezeLinesOfMoves } from './count-freeze';
import { refuseWith } from './line-support';

/** Move line after checks, before the destination key is interned. */
export interface MoveLineDraft {
  readonly index: number;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly base: BaseQuantity;
  readonly fromStockKeyId: string;
  readonly toDimensions: StockKeyDimensions;
}

/** One line ready to take stock from a key and add it to another. */
export interface PreparedMove {
  readonly index: number;
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly base: BaseQuantity;
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
  /** Field named on insufficient_stock; defaults to `lines.${index}.quantity`. */
  readonly quantityField?: string;
}

export interface MoveSession {
  readonly tx: AppDatabase;
  readonly stamp: WriteStamp;
  readonly actor: { readonly label: string };
}

/** Interns every draft's destination once in identity order, then fills the ids. */
export async function finishMoveLines(
  session: { tx: AppDatabase; stamp: WriteStamp },
  drafts: readonly MoveLineDraft[],
): Promise<PreparedMove[]> {
  const idsByIdentity = await internStockKeysInOrder(
    session.tx,
    session.stamp,
    drafts.map((draft) => draft.toDimensions),
  );
  return drafts.map((draft) => ({
    index: draft.index,
    quantity: draft.quantity,
    base: draft.base,
    fromStockKeyId: draft.fromStockKeyId,
    toStockKeyId: requireInternedKeyId(idsByIdentity, draft.toDimensions),
  }));
}

/** Names the key and what is free to take, so the caller can see why the stock was refused. */
export async function refuseInsufficientStock(
  tx: AppDatabase,
  move: PreparedMove,
): Promise<never> {
  const [read] = await readBalances(tx, [move.fromStockKeyId]);
  const unreserved = read
    ? plainString(parseDecimal(read.onHand).minus(parseDecimal(read.reserved)))
    : '0';
  return refuseWith(
    inventoryCommandErrors.insufficientStock,
    move.quantityField ?? `lines.${move.index}.quantity`,
    `stock key ${move.fromStockKeyId} has ${unreserved} unreserved`,
  );
}

/** The named key's dimensions with another location (status and owner unchanged). */
export function dimensionsWithLocation(key: StockKeyRecord, locationId: string): StockKeyDimensions {
  return {
    branchId: key.branchId,
    itemId: key.itemId,
    variantId: key.variantId,
    locationId,
    lotId: key.lotId,
    serialId: key.serialId,
    handlingUnitId: key.handlingUnitId,
    segmentId: key.segmentId,
    status: key.status,
    statusReason: key.statusReason,
    ownerKind: ownerKindSchema.parse(key.ownerKind),
    ownerPartyId: key.ownerPartyId,
  };
}

/** Takes from the from keys and adds to the to keys, each in stock key order. */
export async function moveBalances(
  session: MoveSession,
  branchId: string,
  prepared: readonly PreparedMove[],
): Promise<void> {
  const common = {
    tenantId: session.stamp.tenantId,
    branchId,
    actorId: session.stamp.actorId,
    at: session.stamp.at,
  };
  const steps = prepared.flatMap((move) => [
    { move, stockKeyId: move.fromStockKeyId, direction: 'decrease' as const },
    { move, stockKeyId: move.toStockKeyId, direction: 'increase' as const },
  ]);
  steps.sort((left, right) => left.stockKeyId.localeCompare(right.stockKeyId));
  for (const { move, stockKeyId, direction } of steps) {
    const qtyBase = move.base.baseQuantity.value;
    if (direction === 'increase') {
      await increaseBalance(session.tx, { ...common, stockKeyId, qtyBase });
    } else if (
      (await decreaseBalanceUnreserved(session.tx, { ...common, stockKeyId, qtyBase })) === null
    ) {
      await refuseInsufficientStock(session.tx, move);
    }
  }
}

/**
 * Raises every named key in one statement, for a posting that only adds stock. Lines on the same
 * key are summed, and the keys go in stock key order, the lock order of every posting.
 */
export async function increaseBalancesTogether(
  session: { tx: AppDatabase; stamp: WriteStamp },
  branchId: string,
  increases: readonly { readonly stockKeyId: string; readonly qtyBase: string }[],
): Promise<void> {
  const perKey = new Map<string, { qtyBase: string; lineCount: number }>();
  for (const { stockKeyId, qtyBase } of increases) {
    const earlier = perKey.get(stockKeyId);
    perKey.set(stockKeyId, {
      qtyBase: earlier ? addDecimal(earlier.qtyBase, qtyBase) : qtyBase,
      lineCount: (earlier?.lineCount ?? 0) + 1,
    });
  }
  const rows = [...perKey.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([stockKeyId, total]) => ({ stockKeyId, ...total }));
  await increaseBalances(session.tx, {
    tenantId: session.stamp.tenantId,
    branchId,
    actorId: session.stamp.actorId,
    at: session.stamp.at,
    rows,
  });
}

export interface LedgerMovementFields {
  readonly movementType: string;
  readonly commandId: string;
  readonly businessDate: string;
  readonly reasonCode: string | null;
  readonly note: string | null;
  readonly dispositionId: string | null;
  readonly sourceDocumentType: string | null;
  readonly sourceDocumentId: string | null;
  readonly sourceDocumentCode: string | null;
  readonly reversalOf?: string | null;
}

/** Writes the movement and its lines; returns ids in command line order. */
export async function storeMoveLedger(
  session: MoveSession,
  posted: {
    branchId: string;
    prepared: readonly PreparedMove[];
    fields: LedgerMovementFields;
  },
): Promise<{
  movementId: string;
  lineIds: string[];
  lines: { lineId: string; fromStockKeyId: string; toStockKeyId: string }[];
}> {
  const { branchId, prepared, fields } = posted;
  const { tx, stamp, actor } = session;
  await assertStockNotFrozen(tx, freezeLinesOfMoves(prepared));
  const movementId = uuidv7();
  await insertMovement(tx, stamp, {
    id: movementId,
    branchId,
    movementType: fields.movementType,
    commandId: fields.commandId,
    businessDate: fields.businessDate,
    postedAt: stamp.at,
    postedByName: actor.label,
    sourceDocumentType: fields.sourceDocumentType,
    sourceDocumentId: fields.sourceDocumentId,
    sourceDocumentCode: fields.sourceDocumentCode,
    reasonCode: fields.reasonCode,
    note: fields.note,
    dispositionId: fields.dispositionId,
    reversalOf: fields.reversalOf ?? null,
  });
  const numbered = prepared.map((move) => ({ move, lineId: uuidv7() }));
  await insertMovementLines(
    tx,
    stamp,
    numbered.map(({ move, lineId }) => ({
      id: lineId,
      branchId,
      movementId,
      lineNumber: move.index + 1,
      fromStockKeyId: move.fromStockKeyId,
      toStockKeyId: move.toStockKeyId,
      quantityValue: move.quantity.value,
      quantityUnit: move.quantity.unit,
      baseQuantity: move.base.baseQuantity.value,
      conversionTier: move.base.tier,
      conversionFactor: move.base.factor,
    })),
  );
  return {
    movementId,
    lineIds: numbered.map(({ lineId }) => lineId),
    lines: numbered.map(({ move, lineId }) => ({
      lineId,
      fromStockKeyId: move.fromStockKeyId,
      toStockKeyId: move.toStockKeyId,
    })),
  };
}
