import {
  inventoryEventNames,
  statusChangedEventSchema,
  stockMovedEventSchema,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import type { WriteStamp } from '@loomtiq/write';
import type { BaseQuantity } from '../domain/base-quantity';
import type { NewMovement } from '../infra/ledger-repository';
import { insertOutboxEvents, type NewOutboxEvent } from '../infra/outbox-repository';
import { findStockKeys, type StockKeyRecord } from '../infra/stock-key-repository';
import { sourceDocumentOf } from './read-movement';

/** A stored movement line, as both ledger writers hold it. */
export interface StoredMovementLine {
  readonly lineId: string;
  readonly lineNumber: number;
  readonly entry: {
    readonly quantity: { readonly value: string; readonly unit: string };
    readonly base: BaseQuantity;
    readonly fromStockKeyId: string;
    readonly toStockKeyId: string;
  };
}

type StockKeysById = ReadonlyMap<string, StockKeyRecord>;

const schemaByEventName = {
  [inventoryEventNames.stockMoved]: stockMovedEventSchema,
  [inventoryEventNames.statusChanged]: statusChangedEventSchema,
} as const;

/**
 * The whole identity of a stock key. A new key dimension goes here and into the contract's line
 * end together: the schema drops a field it does not know, without an error.
 */
function lineEndOf(key: StockKeyRecord) {
  return {
    stockKeyId: key.id,
    locationId: key.locationId,
    status: key.status,
    statusReason: key.statusReason,
    ownerKind: key.ownerKind,
    ownerPartyId: key.ownerPartyId,
    segmentId: key.segmentId,
    lotId: key.lotId,
    serialId: key.serialId,
    handlingUnitId: key.handlingUnitId,
  };
}

/** Converted and stored quantities carry trailing zeros; an event never does. */
function plainQuantity(quantity: { readonly value: string; readonly unit: string }) {
  return { value: plainString(parseDecimal(quantity.value)), unit: quantity.unit };
}

function requireStockKey(
  keys: StockKeysById,
  stockKeyId: string,
  line: StoredMovementLine,
): StockKeyRecord {
  const key = keys.get(stockKeyId);
  if (!key) {
    throw new Error(
      `Movement line ${line.lineId} names stock key ${stockKeyId}, which is not visible.`,
    );
  }
  return key;
}

function eventLineOf(line: StoredMovementLine, keys: StockKeysById) {
  const { entry, lineId, lineNumber } = line;
  const from = requireStockKey(keys, entry.fromStockKeyId, line);
  const to = requireStockKey(keys, entry.toStockKeyId, line);
  return {
    lineId,
    lineNumber,
    itemId: from.itemId,
    variantId: from.variantId,
    from: lineEndOf(from),
    to: lineEndOf(to),
    quantity: plainQuantity(entry.quantity),
    baseQuantity: plainQuantity(entry.base.baseQuantity),
  };
}

type EventLine = ReturnType<typeof eventLineOf>;

function changesStatusInPlace({ from, to }: EventLine): boolean {
  return from.locationId === to.locationId && from.status !== to.status;
}

function movementEvent(
  eventName: keyof typeof schemaByEventName,
  movement: NewMovement,
  lines: readonly EventLine[],
): NewOutboxEvent {
  const eventId = uuidv7();
  const parsed = schemaByEventName[eventName].safeParse({
    eventId,
    occurredAt: movement.postedAt.toISOString(),
    movementId: movement.id,
    commandId: movement.commandId,
    movementType: movement.movementType,
    branchId: movement.branchId,
    businessDate: movement.businessDate,
    reversalOf: movement.reversalOf,
    sourceDocument: sourceDocumentOf(movement),
    reasonCode: movement.reasonCode,
    dispositionId: movement.dispositionId,
    lines,
  });
  if (!parsed.success) {
    // The log keeps an error's message but not its cause, so the message names the fields.
    const fields = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Movement ${movement.id} does not fit the event ${eventName} at ${fields}.`, {
      cause: parsed.error,
    });
  }
  return {
    id: eventId,
    branchId: movement.branchId,
    eventName,
    movementId: movement.id,
    orderingKey: movement.reversalOf ?? movement.id,
    payload: parsed.data,
  };
}

/**
 * The events of one movement: `stock_moved` with every line, and `status_changed` with the lines
 * that keep their location and change status, when there are any.
 */
export function movementEventsOf(
  movement: NewMovement,
  storedLines: readonly StoredMovementLine[],
  keys: StockKeysById,
): NewOutboxEvent[] {
  const lines = storedLines.map((line) => eventLineOf(line, keys));
  const stockMoved = movementEvent(inventoryEventNames.stockMoved, movement, lines);
  const statusLines = lines.filter(changesStatusInPlace);
  if (statusLines.length === 0) {
    return [stockMoved];
  }
  return [stockMoved, movementEvent(inventoryEventNames.statusChanged, movement, statusLines)];
}

/**
 * Stores the events of a movement in the posting's own transaction, so a refused or replayed
 * command leaves none. Only the two ledger writers call it, after the lines are stored.
 */
export async function appendMovementEvents(
  { tx, stamp }: { readonly tx: AppDatabase; readonly stamp: WriteStamp },
  movement: NewMovement,
  storedLines: readonly StoredMovementLine[],
): Promise<void> {
  const keyIds = storedLines.flatMap(({ entry }) => [entry.fromStockKeyId, entry.toStockKeyId]);
  const keys = await findStockKeys(tx, [...new Set(keyIds)]);
  await insertOutboxEvents(tx, stamp, movementEventsOf(movement, storedLines, keys));
}
