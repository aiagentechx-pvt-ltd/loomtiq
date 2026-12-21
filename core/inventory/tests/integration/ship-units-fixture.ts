import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, type TestDatabase } from '@loomtiq/testing';
import { shipHandlingUnitsCommand } from '../../index';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { balance, movement, movementLine, stockKey } from '../../infra/schema';
import { DAY, factoryAt, nar, receiveAt, type Parent } from './handling-unit-fixtures';
import { clerk, countRows, runCommand } from './inventory-fixtures';

/** A ship line, maybe with what the caller expects the unit to hold. */
interface UnitLine {
  handlingUnitId: string;
  expectedContents?: { stockKeyId: string; baseQuantity: { value: string; unit: string } }[];
}

/** Receives 10 of an item into a unit, maybe on a pallet, and returns the stock key. */
export async function receiveInto(
  stock: { itemId: string; placeId: string },
  unit: { code: string; parent?: Parent; typeKey?: string },
  branch: 0 | 1 = 0,
): Promise<string> {
  const { data: received } = await receiveAt(branch, [
    {
      itemId: stock.itemId,
      variantId: null,
      quantity: nar('10'),
      toLocationId: stock.placeId,
      handlingUnit: {
        code: unit.code,
        typeKey: unit.typeKey ?? 'type_box',
        parent: unit.parent ?? null,
      },
    },
  ]);
  const [line] = received.lines;
  if (line === undefined) {
    throw new Error(`The receipt into ${unit.code} returned no line.`);
  }
  return line.toStockKeyId;
}

export function dispatchDocument() {
  return { type: 'dispatch', id: uuidv7(), code: 'DSP-00001' };
}

export function shipUnits(lines: UnitLine[], options: { commandId?: string; branch?: 0 | 1 } = {}) {
  return runCommand(shipHandlingUnitsCommand(factoryAt(options.branch)), {
    commandId: options.commandId ?? uuidv7(),
    businessDate: DAY,
    sourceDocument: dispatchDocument(),
    lines,
  });
}

/** Every unit's parent, every balance, and how many rows the ledger, the keys and the audit hold. */
export async function stockSnapshot(database: TestDatabase) {
  const parents = await asUser(database, clerk(), (tx) =>
    tx
      .select({ code: handlingUnit.code, parent: handlingUnit.parentHandlingUnitId })
      .from(handlingUnit),
  );
  const balances = await asUser(database, clerk(), (tx) => tx.select().from(balance));
  const audits = await asUser(database, clerk(), (tx) => tx.select().from(auditEntryProbe));
  return {
    parents: parents.map((row) => `${row.code}:${row.parent}`).sort(),
    balances: balances.map((row) => `${row.stockKeyId}:${row.qtyBase}:${row.reservedBase}`).sort(),
    audits: audits.length,
    movements: await countRows(movement),
    lines: await countRows(movementLine),
    keys: await countRows(stockKey),
  };
}
