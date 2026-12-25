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
import {
  readHandlingUnitContents,
  readNestedUnits,
  readUnitsAndParents,
  type HandlingUnitNode,
} from '../infra/handling-unit-repository';
import { findItemCopies } from '../infra/item-copy-repository';
import { findLots, type StoredLot } from '../infra/lot-repository';
import { findPickKeys, type PickKeyRow } from '../infra/pick-order-queries';
import { findStockKeys } from '../infra/stock-key-repository';
import { findLifeRulesForItems } from '../infra/tracking-policy-repository';
import { defaultPolicyOf, type AllocationPorts } from './allocation-plan';
import { presentIds } from './present-ids';
import {
  parseQuery,
  readInScope,
  type InventoryReader,
  type InventoryReadPorts,
} from './read-deps';
import { quantityIn } from './read-quantities';
import { unitsAbove } from './units-above';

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

/** One row: a loose stock key, or an outermost handling unit with the item's keys inside it. */
interface PickGroup {
  readonly unit: HandlingUnitNode | null;
  readonly keys: PickKeyRow[];
}

interface DescribedGroup extends OrderedStock {
  readonly unit: HandlingUnitNode | null;
  /** The lot everything in the row is in; null when it is in several, or some of it in none. */
  readonly lot: StoredLot | null;
  readonly onHand: string;
}

function groupKeys(
  keys: readonly PickKeyRow[],
  units: ReadonlyMap<string, HandlingUnitNode>,
): PickGroup[] {
  const groups = new Map<string, PickGroup>();
  for (const key of keys) {
    const unit = unitsAbove(key.handlingUnitId, units).at(-1) ?? null;
    const rowId = unit?.id ?? key.stockKeyId;
    const group = groups.get(rowId) ?? { unit, keys: [] };
    group.keys.push(key);
    groups.set(rowId, group);
  }
  return [...groups.values()];
}

/**
 * The lot of every stock key in each outermost unit, by unit id. All stock counts, other items and
 * held stock too, because the unit leaves as a whole.
 */
async function lotIdsInUnits(
  tx: AppDatabase,
  outermostUnits: ReadonlyMap<string, HandlingUnitNode>,
): Promise<ReadonlyMap<string, (string | null)[]>> {
  const nested = await readNestedUnits(tx, [...outermostUnits.keys()]);
  const units = new Map([...outermostUnits, ...nested]);
  const contents = await readHandlingUnitContents(tx, [...units.keys()]);
  const stockKeys = await findStockKeys(
    tx,
    contents.map((content) => content.stockKeyId),
  );
  const lotIds = new Map<string, (string | null)[]>();
  for (const { stockKeyId, handlingUnitId } of contents) {
    const outermost = unitsAbove(handlingUnitId, units).at(-1);
    if (outermost !== undefined) {
      const known = lotIds.get(outermost.id) ?? [];
      lotIds.set(outermost.id, [...known, stockKeys.get(stockKeyId)?.lotId ?? null]);
    }
  }
  return lotIds;
}

function lotOf(lotId: string | null, lots: ReadonlyMap<string, StoredLot>): StoredLot | null {
  if (lotId === null) {
    return null;
  }
  const lot = lots.get(lotId);
  if (lot === undefined) {
    throw new Error(`Stock names lot ${lotId}, which was not found.`);
  }
  return lot;
}

/** The names and facts of each row, from the lots of everything that would leave with it. */
async function describeGroups(
  tx: AppDatabase,
  groups: readonly PickGroup[],
): Promise<DescribedGroup[]> {
  const outermostUnits = new Map(groups.flatMap(({ unit }) => (unit ? [[unit.id, unit]] : [])));
  const lotIdsOfUnit = await lotIdsInUnits(tx, outermostUnits);
  const rows = groups.map(({ unit, keys }) => {
    const itemLotIds = keys.map((key) => key.lotId);
    return { unit, keys, lotIds: unit ? (lotIdsOfUnit.get(unit.id) ?? itemLotIds) : itemLotIds };
  });
  const lots = await findLots(tx, presentIds(rows.flatMap((row) => row.lotIds)));
  return rows.map(({ unit, keys, lotIds }) => {
    const distinctLotIds = [...new Set(lotIds)];
    const expiryDates = distinctLotIds.flatMap((lotId) => lotOf(lotId, lots)?.expiryDate ?? []);
    return {
      unit,
      stockKeyId: keys.map((key) => key.stockKeyId).sort()[0] ?? '',
      lot: distinctLotIds.length === 1 ? lotOf(distinctLotIds[0] ?? null, lots) : null,
      expiryDate: expiryDates.sort()[0] ?? null,
      firstInAt: new Date(Math.min(...keys.map((key) => key.firstInAt.getTime()))),
      onHand: keys.map((key) => key.onHand).reduce(addDecimal, '0'),
    };
  });
}

/** The item's own dispatch minimum, else the tenant's, else none. */
async function dispatchMinimumOf(
  tx: AppDatabase,
  ports: PickOrderPorts,
  asked: { itemId: string; tenantId: string; branchId: string; at: Date },
): Promise<LifeSpan | null> {
  const { itemId, ...tenant } = asked;
  const itemMinimum = (await findLifeRulesForItems(tx, [itemId])).get(itemId)?.dispatchMinimumLife;
  if (itemMinimum) {
    return itemMinimum;
  }
  const tenantRules = await ports.shelfLifeRules?.(tx, tenant);
  return tenantRules?.dispatchMinimumLife ?? null;
}

async function unitCodesOfItem(tx: AppDatabase, ports: PickOrderPorts, itemId: string) {
  const item = (await findItemCopies(tx, [itemId])).get(itemId);
  if (item === undefined) {
    throw new Error(`Item ${itemId} has stock, but no copy.`);
  }
  return { baseUnitId: item.baseUnitId, codes: await ports.unitCodes(tx, [item.baseUnitId]) };
}

/**
 * One item's available stock in the order the default allocation policy takes it, one row per
 * outermost handling unit or loose stock key (ADR-0038 D5). Stock with too little life left for a
 * dispatch is marked, never left out. A unit is ranked and marked by everything inside it, but its
 * on-hand is the item's available stock only. The statements are one driving query, the climb and
 * the descent of the units (at most five levels each) and id lookups, so their number does not grow
 * with the rows.
 */
export async function readPickOrder(
  reader: InventoryReader,
  ports: PickOrderPorts,
  request: PickOrderRequest,
): Promise<PickOrder> {
  const { itemId, placeId } = parseQuery(pickOrderQuerySchema, request.query);
  const { branchId, today, at } = request;
  const policy = defaultPolicyOf(ports);
  const policyFacts = {
    policy: { id: policy.id, version: policy.version },
    ordered: policy.order[0] === 'first_expired',
  };
  return readInScope(reader, async (tx) => {
    const keys = await findPickKeys(tx, { branchId, itemId, placeId });
    if (keys.length === 0) {
      return { ...policyFacts, rows: [] };
    }
    const units = await readUnitsAndParents(tx, presentIds(keys.map((key) => key.handlingUnitId)));
    const groups = await describeGroups(tx, groupKeys(keys, units));
    const { baseUnitId, codes } = await unitCodesOfItem(tx, ports, itemId);
    const { tenantId } = reader.auth;
    const minimum = await dispatchMinimumOf(tx, ports, { itemId, tenantId, branchId, at });
    const rows = orderCandidates(policy, groups).map((group) => ({
      kind: group.unit === null ? 'loose' : 'unit',
      stockKeyId: group.unit === null ? group.stockKeyId : null,
      handlingUnit: group.unit,
      lot: group.lot,
      expiryDate: group.expiryDate,
      onHand: quantityIn(codes, baseUnitId, group.onHand),
      belowMinimumLife: group.expiryDate !== null && isShortLife(group.expiryDate, today, minimum),
    }));
    return pickOrderSchema.parse({ ...policyFacts, rows });
  });
}
