import {
  handlingUnitViewSchema,
  inventoryReadLimits,
  inventoryReadPaths,
  productionOrderPageSchema,
  productionOrderPaths,
  productionOrderSchema,
  scanResultSchema,
  stockPageSchema,
  type ProductionOrder,
  type ScanReference,
  type StockLine,
} from '@loomtiq/contracts';
import type { FieldApi } from '@loomtiq/mobile-kit';
import { choicesFor, openLines, weightOnLabel, type ScannedStock } from './dispense-steps';

export const readOrder = (api: FieldApi, orderId: string): Promise<ProductionOrder> =>
  api.read(productionOrderPaths.detail.replace('{orderId}', orderId), productionOrderSchema);

/** The order with this number that is being made, or nothing. */
export async function readOrderInWork(
  api: FieldApi,
  number: string,
): Promise<ProductionOrder | undefined> {
  const path = `${productionOrderPaths.list}?number=${encodeURIComponent(number)}`;
  const { rows } = await api.read(path, productionOrderPageSchema);
  const inWork = rows.find(({ status }) => status === 'released' || status === 'in_progress');
  return inWork === undefined ? undefined : readOrder(api, inWork.orderId);
}

/** Every stock line the filter matches: the read is paged. */
async function readStock(api: FieldApi, filter: string, pageToken?: string): Promise<StockLine[]> {
  const token = pageToken === undefined ? '' : `&pageToken=${encodeURIComponent(pageToken)}`;
  const path = `${inventoryReadPaths.stock}?${filter}&pageSize=${inventoryReadLimits.pageSizeMax}${token}`;
  const { rows, nextPageToken } = await api.read(path, stockPageSchema);
  return nextPageToken === null
    ? rows
    : [...rows, ...(await readStock(api, filter, nextPageToken))];
}

/** The stock read finds a lot by a part of its code, so the lot itself is picked out of the answer. */
async function readLot(
  api: FieldApi,
  { lotId, code, item }: Extract<ScanReference, { kind: 'lot' }>,
): Promise<StockLine[]> {
  const rows = await readStock(api, `itemId=${item.id}&search=${encodeURIComponent(code)}`);
  return rows.filter(({ lot }) => lot?.id === lotId);
}

async function readUnit(api: FieldApi, handlingUnitId: string): Promise<StockLine[]> {
  const path = inventoryReadPaths.handlingUnit.replace('{handlingUnitId}', handlingUnitId);
  const unit = await api.read(path, handlingUnitViewSchema);
  return [...unit.contents, ...unit.nestedContents];
}

function readReference(api: FieldApi, reference: ScanReference): Promise<StockLine[]> {
  switch (reference.kind) {
    case 'lot':
      return readLot(api, reference);
    case 'handling_unit':
      return readUnit(api, reference.handlingUnitId);
    case 'variant':
      return readStock(api, `variantId=${reference.variantId}`);
    case 'location':
      return Promise.resolve([]);
  }
}

/** A label with an item number and a lot names the item too, but the lot says which stock it is. */
function stockReferences(references: readonly ScanReference[]): ScanReference[] {
  const named = references.filter(({ kind }) => kind !== 'location');
  const lotsAndUnits = named.filter(({ kind }) => kind !== 'variant');
  return lotsAndUnits.length > 0 ? lotsAndUnits : named;
}

/** What a scan of stock means for the order. */
export type StockScan =
  | { kind: 'found'; scanned: ScannedStock }
  /** The code names no stock at all. */
  | { kind: 'unknown' }
  /** It names an item that no open line of the order asks for. */
  | { kind: 'otherItem' }
  | { kind: 'nothingLeft' };

export async function scanStock(
  api: FieldApi,
  order: ProductionOrder,
  code: string,
): Promise<StockScan> {
  const path = `${inventoryReadPaths.scan}?scanned=${encodeURIComponent(code)}`;
  const { references, gs1Elements } = await api.read(path, scanResultSchema);
  const named = stockReferences(references);
  if (named.length === 0) {
    return { kind: 'unknown' };
  }
  const itemIds = new Set(openLines(order).map(({ item }) => item.id));
  const wanted = named.filter(
    (reference) => !('item' in reference) || itemIds.has(reference.item.id),
  );
  if (wanted.length === 0) {
    return { kind: 'otherItem' };
  }
  const found = await Promise.all(wanted.map((reference) => readReference(api, reference)));
  const stockLines = found.flat();
  if (stockLines.length === 0) {
    return { kind: 'nothingLeft' };
  }
  const choices = choicesFor(order, stockLines);
  return choices.length === 0
    ? { kind: 'otherItem' }
    : { kind: 'found', scanned: { code, choices, weight: weightOnLabel(gs1Elements) } };
}
