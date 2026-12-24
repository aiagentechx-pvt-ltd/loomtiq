import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString, subtractDecimal } from '@loomtiq/decimal';
import { type WriteStamp } from '@loomtiq/write';
import { type BaseQuantity } from '../domain/base-quantity';
import { ownerKindSchema, type StockKeyDimensions } from '../domain/stock-key';
import { insertMovement, insertMovementLines } from '../infra/ledger-repository';
import {
  internStockKeysInOrder,
  requireInternedKeyId,
  type StockKeyRecord,
} from '../infra/stock-key-repository';
import { changeBalancesTogether, freeOf, type BalanceStep } from './balance-changes';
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

/** Takes a line's stock from its from key. The refusal names the key and what was free to take. */
export function takingStep(move: PreparedMove): BalanceStep {
  return {
    stockKeyId: move.fromStockKeyId,
    onHandChange: subtractDecimal('0', move.base.baseQuantity.value),
    reservedChange: '0',
    refuse: (balance) =>
      refuseWith(
        inventoryCommandErrors.insufficientStock,
        move.quantityField ?? `lines.${move.index}.quantity`,
        `stock key ${move.fromStockKeyId} has ${plainString(parseDecimal(freeOf(balance)))} unreserved`,
      ),
  };
}

/** Adds a line's stock to its to key. */
export function addingStep(move: PreparedMove): BalanceStep {
  return {
    stockKeyId: move.toStockKeyId,
    onHandChange: move.base.baseQuantity.value,
    reservedChange: '0',
    refuse: () => {
      throw new Error(`Stock key ${move.toStockKeyId} refused stock that was added to it.`);
    },
  };
}

/** The named key's dimensions with another location (status and owner unchanged). */
export function dimensionsWithLocation(
  key: StockKeyRecord,
  locationId: string,
): StockKeyDimensions {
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

/** Takes from the from keys and adds to the to keys. */
export async function moveBalances(
  session: MoveSession,
  branchId: string,
  prepared: readonly PreparedMove[],
): Promise<void> {
  await changeBalancesTogether(
    session,
    branchId,
    prepared.flatMap((move) => [takingStep(move), addingStep(move)]),
  );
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
