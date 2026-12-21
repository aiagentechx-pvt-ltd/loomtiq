import { receivedUnitsSchema, type ReceivedUnits, type StockAttribute } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { findPalletsOfReceipt, findReceivedUnitsOfReceipt } from '../infra/received-unit-queries';
import type { AppDatabase } from '@loomtiq/db';
import { findReceiptHeader } from '../infra/read-queries';
import { notFound } from './errors';
import { quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

type StoredAttribute = Awaited<
  ReturnType<typeof findReceivedUnitsOfReceipt>
>[number]['attributes'][number];

/** The measured value a received unit's typed columns store. */
function measuredAttributeOf(row: StoredAttribute): StockAttribute {
  const base = { code: row.attributeCode, source: 'measured' } as const;
  if (row.valueDecimal !== null) {
    return {
      ...base,
      value: plainString(parseDecimal(row.valueDecimal)),
      ...(row.valueUnit === null ? {} : { unit: row.valueUnit }),
    };
  }
  if (row.valueDate !== null) {
    return { ...base, value: row.valueDate };
  }
  if (row.valueBool !== null) {
    return { ...base, value: row.valueBool ? 'true' : 'false' };
  }
  if (row.valueText !== null) {
    return { ...base, value: row.valueText };
  }
  throw new Error(`Attribute ${row.attributeCode} has no typed value.`);
}

/** The received units of a goods receipt in received order, and its pallets in opened order: three statements. */
async function loadReceivedUnits(tx: AppDatabase, goodsReceiptId: string) {
  const stored = await findReceivedUnitsOfReceipt(tx, goodsReceiptId);
  const pallets = await findPalletsOfReceipt(tx, goodsReceiptId);
  const palletTypeOf = new Map(pallets.map((pallet) => [pallet.code, pallet.typeKey]));
  const units = stored.map((unit) => {
    const palletTypeKey = palletTypeOf.get(unit.palletCode);
    if (!palletTypeKey) {
      throw new Error(`Pallet ${unit.palletCode} of unit ${unit.id} was not visible.`);
    }
    return {
      unitId: unit.id,
      packageId: unit.expectedReceiptUnitId,
      purchaseOrderLineId: unit.purchaseOrderLineId,
      code: unit.code,
      typeKey: unit.typeKey,
      quantity: quantityOf(unit.quantityValue, unit.quantityUnit),
      attributes: unit.attributes.map(measuredAttributeOf),
      pallet: { code: unit.palletCode, typeKey: palletTypeKey },
      receivedAt: unit.receivedAt.toISOString(),
      receivedBy: { id: unit.receivedById, name: unit.receivedByName },
    };
  });
  return { units, pallets };
}

/** The units a goods receipt received and the pallets they sit on, read in the caller's scope. */
export async function readReceivedUnits(
  caller: PurchasingReadCaller,
  goodsReceiptId: string,
): Promise<ReceivedUnits> {
  return readInScope(caller, async (tx) => {
    const receipt = await findReceiptHeader(tx, goodsReceiptId);
    if (!receipt) {
      throw notFound('Goods receipt', goodsReceiptId);
    }
    const { units, pallets } = await loadReceivedUnits(tx, goodsReceiptId);
    return receivedUnitsSchema.parse({
      goodsReceiptId,
      units: units.map((unit) => ({
        unitId: unit.unitId,
        packageId: unit.packageId,
        code: unit.code,
        typeKey: unit.typeKey,
        quantity: unit.quantity,
        attributes: unit.attributes,
        palletCode: unit.pallet.code,
        receivedAt: unit.receivedAt,
        receivedBy: unit.receivedBy,
      })),
      pallets: pallets.map((pallet) => ({
        code: pallet.code,
        typeKey: pallet.typeKey,
        unitCount: pallet.unitCount,
        openedAt: pallet.openedAt.toISOString(),
        closedAt: pallet.closure?.closedAt.toISOString() ?? null,
        closedBy: pallet.closure
          ? { id: pallet.closure.closedById, name: pallet.closure.closedByName }
          : null,
      })),
    });
  });
}

type LoadedUnit = Awaited<ReturnType<typeof loadReceivedUnits>>['units'][number];

/** The unit as a goods receipt line shows it. */
function lineUnitView(unit: LoadedUnit) {
  return {
    unitId: unit.unitId,
    code: unit.code,
    typeKey: unit.typeKey,
    quantity: unit.quantity,
    attributes: unit.attributes,
    matchesDeclaredUnitId: unit.packageId,
    pallet: unit.pallet,
  };
}

/**
 * Each unit goes under the line of its declared package's order line; with two such lines, the first
 * in line order. The read never refuses: confirming does.
 */
function groupUnitsByLine(
  lines: readonly { readonly id: string; readonly purchaseOrderLineId: string }[],
  units: readonly LoadedUnit[],
): Map<string, ReturnType<typeof lineUnitView>[]> {
  const firstLineOfOrderLine = new Map<string, string>();
  for (const line of lines) {
    if (!firstLineOfOrderLine.has(line.purchaseOrderLineId)) {
      firstLineOfOrderLine.set(line.purchaseOrderLineId, line.id);
    }
  }
  const unitsOfLine = new Map<string, ReturnType<typeof lineUnitView>[]>();
  for (const unit of units) {
    const lineId = firstLineOfOrderLine.get(unit.purchaseOrderLineId);
    if (lineId) {
      unitsOfLine.set(lineId, [...(unitsOfLine.get(lineId) ?? []), lineUnitView(unit)]);
    }
  }
  return unitsOfLine;
}

/** The units of a goods receipt grouped under its lines, in received order. */
export async function receivedUnitsOfLines(
  tx: AppDatabase,
  goodsReceiptId: string,
  lines: readonly { readonly id: string; readonly purchaseOrderLineId: string }[],
) {
  const { units } = await loadReceivedUnits(tx, goodsReceiptId);
  return groupUnitsByLine(lines, units);
}
