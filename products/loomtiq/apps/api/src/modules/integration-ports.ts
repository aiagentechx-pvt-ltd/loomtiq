import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { IntegrationHttpPorts, IntegrationPorts } from '@loomtiq/integration';
import { fileAdapter } from '@loomtiq/integration-file';
import {
  readLocationsByIds,
  readLotCodes,
  readOutboxEvents,
  readOutboxEventsByIds,
  readStockTotals,
  readVariantCodes,
  virtualLocationTypes,
  type InventoryReadPorts,
} from '@loomtiq/inventory';
import { readPartiesByIds } from '@loomtiq/master-data';
import { findBranchCodes } from '@loomtiq/org';
import { readGoodsReceipt, type PurchasingPorts } from '@loomtiq/purchasing';
import { readUnitsByCodes } from '@loomtiq/reference';
import { WriteError, WriteErrorCode, type WriteCaller } from '@loomtiq/write';
import { itemLookup, namedLookup } from './named-items';

type GoodsReceipts = IntegrationPorts['goodsReceipts'];
type GoodsReceiptOfEvent = NonNullable<ReturnType<Awaited<ReturnType<GoodsReceipts>>['get']>>;
type GoodsReceiptReader = Parameters<typeof readGoodsReceipt>[0];

const virtualTypes: ReadonlySet<string> = new Set(virtualLocationTypes);

const lookupItems = itemLookup();
const lookupParties = namedLookup(readPartiesByIds);

const codesOf = (records: ReadonlyMap<string, { readonly code: string }>) =>
  new Map([...records].map(([id, { code }]) => [id, code]));

const masters: IntegrationPorts['masters'] = async (tx, wanted) => {
  const { branchId, itemIds, variantIds, lotIds, partyIds, locationIds } = wanted;
  const branchCode = (await findBranchCodes(tx, [branchId])).get(branchId);
  if (branchCode === undefined) {
    throw new Error(`Branch ${branchId} is not in the caller's scope.`);
  }
  const locations = await readLocationsByIds(tx, locationIds);
  return {
    branch: { id: branchId, code: branchCode },
    items: codesOf(await lookupItems(tx, itemIds)),
    variants: await readVariantCodes(tx, variantIds),
    lots: await readLotCodes(tx, lotIds),
    parties: codesOf(await lookupParties(tx, partyIds)),
    locations: new Map(
      locations.map(({ id, code, type }) => [id, { code, virtual: virtualTypes.has(type) }]),
    ),
  };
};

/** Every port but the goods receipts. Without `fileRoot` no adapter is installed. */
export function integrationPorts(host: {
  readonly inventory: InventoryReadPorts;
  readonly fileRoot: string | undefined;
}): IntegrationHttpPorts {
  const { inventory, fileRoot } = host;
  return {
    adapters: fileRoot === undefined ? [] : [fileAdapter({ rootPath: fileRoot })],
    outboxEvents: readOutboxEvents,
    outboxEventsById: readOutboxEventsByIds,
    masters,
    stockTotals: (tx, filter) => readStockTotals(tx, { ...filter, ports: inventory }),
    loomtiqUnits: readUnitsByCodes,
    branchCodes: findBranchCodes,
  };
}

/** The fields a record needs: it holds no person. Null for a receipt that posted no movement. */
function receiptOfEvent(receipt: GoodsReceiptDetail): GoodsReceiptOfEvent | null {
  const { id, number, movementId, supplier, lines } = receipt;
  if (receipt.status !== 'confirmed' || number === null || movementId === null) {
    return null;
  }
  return {
    id,
    number,
    movementId,
    supplier: { id: supplier.id, code: supplier.code },
    lines: lines.map((line) => ({
      lineNumber: line.lineNumber,
      itemId: line.item.id,
      toLocationId: line.toLocation.id,
      acceptedQuantity: line.acceptedQuantity,
      unitCount: line.units.length,
      purchaseOrder: line.purchaseOrder,
      purchaseOrderLineId: line.purchaseOrderLineId,
    })),
  };
}

async function receiptOrNull(
  reader: GoodsReceiptReader,
  id: string,
): Promise<GoodsReceiptOfEvent | null> {
  try {
    return receiptOfEvent(await readGoodsReceipt(reader, id));
  } catch (error) {
    if (error instanceof WriteError && error.code === WriteErrorCode.notFound) {
      return null;
    }
    throw error;
  }
}

/**
 * The goods receipts port, reading as `caller` on the port's own transaction. It reads one receipt
 * at a time: design/integration-design.md §6 takes purchasing's one read of a goods receipt.
 */
export function goodsReceiptsFor(
  purchasing: PurchasingPorts,
  caller: Pick<WriteCaller, 'auth' | 'resolver'>,
): GoodsReceipts {
  return async (tx: AppDatabase, ids) => {
    const reader: GoodsReceiptReader = {
      db: tx,
      auth: caller.auth,
      resolver: caller.resolver,
      ports: purchasing,
      activeBranchId: null,
    };
    const receipts = new Map<string, GoodsReceiptOfEvent>();
    for (const id of new Set(ids)) {
      const receipt = await receiptOrNull(reader, id);
      if (receipt) {
        receipts.set(id, receipt);
      }
    }
    return receipts;
  };
}
