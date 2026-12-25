import {
  pickOrderQuerySchema,
  pickOrderSchema,
  type LifeSpan,
  type PickOrder,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal } from '@loomtiq/decimal';
import { orderCandidates, type OrderedStock } from '../domain/allocation-policy';
import { isShortLife } from '../domain/life-left';
import { readUnitsAndParents, type HandlingUnitNode } from '../infra/handling-unit-repository';
import { findItemCopies } from '../infra/item-copy-repository';
import { findLots, type StoredLot } from '../infra/lot-repository';
import { findPickKeys, type PickKeyRow } from '../infra/pick-order-queries';
import { findLifeRulesForItems } from '../infra/tracking-policy-repository';
import { defaultPolicyOf, type AllocationPorts } from './allocation-plan';
import {
  parseQuery,
  readInScope,
  type InventoryReader,
  type InventoryReadPorts,
} from './read-deps';
import { quantityIn } from './read-quantities';
import { unitsAbove, uniqueIds } from './units-above';

type PickOrderPorts = AllocationPorts & Pick<InventoryReadPorts, 'shelfLifeRules'>;

export interface PickOrderRequest {
  readonly query: unknown;
  /** The reader's active branch: stock of another branch is not listed. */
  readonly branchId: string;
  /** The date at the branch now, which the life left is judged on. */
  readonly today: string;
  /** The instant the tenant's shelf-life rules are read for. */
  readonly at: Date;
}

/** One row: a loose stock key, or the outermost handling unit of the keys. */
interface PickGroup extends OrderedStock {
  readonly unit: HandlingUnitNode | null;
  /** The lot all the stock is in; null when it is in several, or in none. */
  readonly lot: StoredLot | null;
  readonly onHand: string;
}

function groupOf(
  keys: readonly [PickKeyRow, ...PickKeyRow[]],
  unit: HandlingUnitNode | null,
  lots: ReadonlyMap<string, StoredLot>,
): PickGroup {
  const [first] = keys;
  const isOneLot = keys.every((key) => key.lotId === first.lotId);
  const expiryDates = keys.flatMap((key) =>
    key.lotId === null ? [] : (lots.get(key.lotId)?.expiryDate ?? []),
  );
  return {
    // The keys come in id order, so the first is the lowest: it decides a tie.
    stockKeyId: first.stockKeyId,
    unit,
    lot: isOneLot && first.lotId !== null ? (lots.get(first.lotId) ?? null) : null,
    expiryDate: expiryDates.sort()[0] ?? null,
    firstInAt: new Date(Math.min(...keys.map((key) => key.firstInAt.getTime()))),
    onHand: keys.map((key) => key.onHand).reduce(addDecimal),
  };
}

function groupKeys(
  keys: readonly PickKeyRow[],
  units: ReadonlyMap<string, HandlingUnitNode>,
  lots: ReadonlyMap<string, StoredLot>,
): PickGroup[] {
  const byRow = new Map<
    string,
    { unit: HandlingUnitNode | null; keys: [PickKeyRow, ...PickKeyRow[]] }
  >();
  for (const key of keys) {
    const unit = unitsAbove(key.handlingUnitId, units).at(-1) ?? null;
    const rowId = unit?.id ?? key.stockKeyId;
    const row = byRow.get(rowId);
    if (row === undefined) {
      byRow.set(rowId, { unit, keys: [key] });
    } else {
      row.keys.push(key);
    }
  }
  return [...byRow.values()].map((row) => groupOf(row.keys, row.unit, lots));
}

/** The item's own dispatch minimum, else the tenant's, else none. */
async function dispatchMinimumOf(
  tx: AppDatabase,
  itemId: string,
  readTenantMinimum: () => Promise<LifeSpan | null>,
): Promise<LifeSpan | null> {
  const lifeRules = await findLifeRulesForItems(tx, [itemId]);
  return lifeRules.get(itemId)?.dispatchMinimumLife ?? (await readTenantMinimum());
}

async function unitCodesOfItem(tx: AppDatabase, ports: PickOrderPorts, itemId: string) {
  const item = (await findItemCopies(tx, [itemId])).get(itemId);
  if (item === undefined) {
    throw new Error(`Item ${itemId} has stock, but no copy.`);
  }
  return { baseUnitId: item.baseUnitId, codes: await ports.unitCodes(tx, [item.baseUnitId]) };
}

/**
 * One item's available stock in the order the branch's allocation policy takes it, one row per
 * outermost handling unit or loose stock key (ADR-0038 D5). It shows and never refuses: stock with
 * too little life left for a dispatch is marked. The statements are one driving query, one climb
 * level per unit depth (at most five) and id lookups, so their number does not grow with the rows.
 */
export async function readPickOrder(
  reader: InventoryReader,
  ports: PickOrderPorts,
  request: PickOrderRequest,
): Promise<PickOrder> {
  const { itemId, placeId } = parseQuery(pickOrderQuerySchema, request.query);
  const { branchId, today, at } = request;
  const policy = defaultPolicyOf(ports);
  const answer = {
    policy: { id: policy.id, version: policy.version },
    ordered: policy.order[0] === 'first_expired',
  };
  return readInScope(reader, async (tx) => {
    const keys = await findPickKeys(tx, { branchId, itemId, placeId });
    if (keys.length === 0) {
      return { ...answer, rows: [] };
    }
    const units = await readUnitsAndParents(tx, uniqueIds(keys.map((key) => key.handlingUnitId)));
    const lots = await findLots(tx, uniqueIds(keys.map((key) => key.lotId)));
    const { baseUnitId, codes } = await unitCodesOfItem(tx, ports, itemId);
    const minimum = await dispatchMinimumOf(tx, itemId, async () => {
      const asked = { tenantId: reader.auth.tenantId, branchId, at };
      return (await ports.shelfLifeRules?.(tx, asked))?.dispatchMinimumLife ?? null;
    });
    const rows = orderCandidates(policy, groupKeys(keys, units, lots)).map((group) => ({
      kind: group.unit === null ? 'loose' : 'unit',
      stockKeyId: group.unit === null ? group.stockKeyId : null,
      handlingUnit: group.unit,
      lot: group.lot,
      expiryDate: group.expiryDate,
      onHand: quantityIn(codes, baseUnitId, group.onHand),
      belowMinimumLife: group.expiryDate !== null && isShortLife(group.expiryDate, today, minimum),
    }));
    return pickOrderSchema.parse({ ...answer, rows });
  });
}
