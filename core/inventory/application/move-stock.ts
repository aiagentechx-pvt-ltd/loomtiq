import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { type WriteStamp } from '@loomtiq/write';
import { type BaseQuantity } from '../domain/base-quantity';
import { ownerKindSchema, type StockKeyDimensions } from '../domain/stock-key';
import { readBalances } from '../infra/balance-repository';
import { findItemCopy, type ItemCopyRecord } from '../infra/item-copy-repository';
import { insertMovement, insertMovementLines } from '../infra/ledger-repository';
import { decreaseBalanceUnreserved, increaseBalance } from '../infra/posting.sql-escape';
import { findLocation, type LocationRecord } from '../infra/location-repository';
import {
  findStockKey,
  internStockKeysInOrder,
  requireInternedKeyId,
  type StockKeyRecord,
} from '../infra/stock-key-repository';
import { baseQuantityOf, refuse, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

const KEY_NOT_FOUND = 'The stock key was not found in this branch.';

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

/** The from key in this branch and its item copy, or a refusal. */
async function loadFromStockKey(
  tx: AppDatabase,
  lookup: { branchId: string; stockKeyId: string; field: string },
): Promise<{ key: StockKeyRecord; item: ItemCopyRecord }> {
  const { branchId, stockKeyId, field } = lookup;
  const key = await findStockKey(tx, stockKeyId);
  if (!key || key.branchId !== branchId) {
    return refuse(`${field}.stockKeyId`, KEY_NOT_FOUND, stockKeyId);
  }
  const item = await findItemCopy(tx, key.itemId);
  if (!item) {
    throw new Error(`Stock key ${key.id} names an item that is not visible.`);
  }
  return { key, item };
}

/** The entered quantity in the item's base unit. */
export async function baseQuantityForMove(
  tx: AppDatabase,
  ports: InventoryPorts,
  entered: {
    quantity: { value: string; unit: string };
    item: ItemCopyRecord;
    field: string;
  },
): Promise<BaseQuantity> {
  return baseQuantityOf(tx, ports, entered);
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

/** The from key in this branch, its item copy, and the location it sits on. */
export async function loadStockKeyWithPlace(
  tx: AppDatabase,
  lookup: { branchId: string; stockKeyId: string; field: string },
): Promise<{ key: StockKeyRecord; item: ItemCopyRecord; place: LocationRecord }> {
  const { key, item } = await loadFromStockKey(tx, lookup);
  const place = await findLocation(tx, key.locationId);
  if (!place) {
    throw new Error(`Stock key ${key.id} names a location that is not visible.`);
  }
  return { key, item, place };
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
