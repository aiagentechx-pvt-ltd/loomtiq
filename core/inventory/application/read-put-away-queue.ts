import {
  putAwayBuckets,
  putAwayQueuePageSchema,
  putAwayQueueLimits,
  putAwayQueueQuerySchema,
  type PutAwayBucket,
  type PutAwayQueuePage,
  type Quantity,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal } from '@loomtiq/decimal';
import { decodeIdCursor, encodeIdCursor } from '../domain/page-cursor';
import { AWAITING_QC } from '../domain/receipt-status';
import { readUnitsAndParents, type HandlingUnitNode } from '../infra/handling-unit-repository';
import { findItemCopies, type ItemCopyRecord } from '../infra/item-copy-repository';
import { findLocations, type LocationRecord } from '../infra/location-repository';
import { findLots, type StoredLot } from '../infra/lot-repository';
import { findPutAwayKeys, type PutAwayKeyRow } from '../infra/put-away-queue-queries';
import { lastMovementsForKeys } from '../infra/stock-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';
import { quantityIn, unitCodesOf } from './read-quantities';

const RECEIVING_PLACE = 'receiving';

/** A row is the outermost handling unit of its keys, or one key with no unit. */
interface QueueGroup {
  readonly rowKey: string;
  readonly bucket: PutAwayBucket;
  readonly unit: HandlingUnitNode | null;
  /** Units met on the way up from the keys, the outermost included. */
  readonly unitCount: number;
  readonly keys: readonly PutAwayKeyRow[];
}

interface Lookups {
  readonly items: ReadonlyMap<string, ItemCopyRecord>;
  readonly lots: ReadonlyMap<string, StoredLot>;
  readonly places: ReadonlyMap<string, LocationRecord>;
  readonly unitCodes: ReadonlyMap<string, string>;
}

interface Content {
  readonly item: ItemCopyRecord;
  readonly lot: StoredLot | null;
  readonly quantity: Quantity;
}

/** A group with the names a row shows, before the last movement is read. */
interface DescribedGroup {
  readonly group: QueueGroup;
  readonly place: LocationRecord;
  readonly contents: readonly Content[];
}

/** Stock in these statuses is never put away loose; inside a unit it holds the unit back. */
function isPutAwayStatus(key: PutAwayKeyRow): boolean {
  return key.status === 'available' || key.status === 'quality_hold';
}

function bucketOfKey(key: PutAwayKeyRow): PutAwayBucket {
  if (key.status === 'available') {
    return 'released';
  }
  const inspecting =
    key.status === 'quality_hold' &&
    key.statusReason === AWAITING_QC &&
    key.locationType === RECEIVING_PLACE;
  return inspecting ? 'to_inspection' : 'qc_hold';
}

/** A group takes the most restrictive bucket of its keys. */
function bucketOfKeys(keys: readonly PutAwayKeyRow[]): PutAwayBucket {
  const ranks = keys.map((key) => putAwayBuckets.indexOf(bucketOfKey(key)));
  return putAwayBuckets[Math.max(...ranks)] ?? 'released';
}

/** The unit a key sits in and every unit above it, outermost last. */
function unitsAbove(
  handlingUnitId: string | null,
  units: ReadonlyMap<string, HandlingUnitNode>,
): HandlingUnitNode[] {
  const path: HandlingUnitNode[] = [];
  let nextId = handlingUnitId;
  while (nextId !== null && path.length <= units.size) {
    const unit = units.get(nextId);
    if (unit === undefined) {
      throw new Error(`Handling unit ${nextId} was not read with its tree.`);
    }
    path.push(unit);
    nextId = unit.parentHandlingUnitId;
  }
  return path;
}

function groupKeys(
  keys: readonly PutAwayKeyRow[],
  units: ReadonlyMap<string, HandlingUnitNode>,
): QueueGroup[] {
  const byRowKey = new Map<
    string,
    { unit: HandlingUnitNode | null; unitIds: Set<string>; keys: PutAwayKeyRow[] }
  >();
  for (const key of keys) {
    const path = unitsAbove(key.handlingUnitId, units);
    const unit = path[path.length - 1] ?? null;
    const rowKey = unit?.id ?? key.stockKeyId;
    const group = byRowKey.get(rowKey) ?? { unit, unitIds: new Set<string>(), keys: [] };
    path.forEach((step) => group.unitIds.add(step.id));
    group.keys.push(key);
    byRowKey.set(rowKey, group);
  }
  return [...byRowKey]
    .filter(([, group]) => group.unit !== null || group.keys.every(isPutAwayStatus))
    .map(([rowKey, group]) => ({
      rowKey,
      bucket: bucketOfKeys(group.keys),
      unit: group.unit,
      unitCount: group.unitIds.size,
      keys: group.keys,
    }));
}

function countByBucket(groups: readonly QueueGroup[]): Record<PutAwayBucket, number> {
  const counts = { released: 0, to_inspection: 0, qc_hold: 0 };
  groups.forEach((group) => {
    counts[group.bucket] += 1;
  });
  return counts;
}

function uniqueIds(ids: readonly (string | null)[]): string[] {
  return [...new Set(ids.flatMap((id) => (id === null ? [] : [id])))];
}

async function loadLookups(
  tx: AppDatabase,
  ports: InventoryReadPorts,
  groups: readonly QueueGroup[],
): Promise<Lookups> {
  const keys = groups.flatMap((group) => group.keys);
  const items = await findItemCopies(tx, uniqueIds(keys.map((key) => key.itemId)));
  const lots = await findLots(tx, uniqueIds(keys.map((key) => key.lotId)));
  const places = await findLocations(tx, uniqueIds(keys.map((key) => key.locationId)));
  const unitCodes = await unitCodesOf(tx, ports, [...items.values()]);
  return { items, lots, places, unitCodes };
}

function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/** One entry per item and lot, its keys summed in the base unit, items by code then lot code. */
function contentsOf(keys: readonly PutAwayKeyRow[], lookups: Lookups): Content[] {
  const totals = new Map<string, { itemId: string; lotId: string | null; onHand: string }>();
  for (const key of keys) {
    const identity = `${key.itemId}/${key.lotId ?? ''}`;
    const total = totals.get(identity);
    const onHand = addDecimal(total?.onHand ?? '0', key.onHand);
    totals.set(identity, { itemId: key.itemId, lotId: key.lotId, onHand });
  }
  const contents = [...totals.values()].map(({ itemId, lotId, onHand }) => {
    const item = lookups.items.get(itemId);
    if (item === undefined) {
      throw new Error(`Stock of item ${itemId} is waiting for put-away, but the item has no copy.`);
    }
    const lot = lotId === null ? null : (lookups.lots.get(lotId) ?? null);
    if (lotId !== null && lot === null) {
      throw new Error(`Stock of item ${item.code} names lot ${lotId}, which was not found.`);
    }
    return { item, lot, quantity: quantityIn(lookups.unitCodes, item.baseUnitId, onHand) };
  });
  return contents.sort(
    (left, right) =>
      compareText(left.item.code, right.item.code) ||
      compareText(left.lot?.code ?? '', right.lot?.code ?? ''),
  );
}

function describeGroup(group: QueueGroup, lookups: Lookups): DescribedGroup {
  const [first] = group.keys;
  const place = first === undefined ? undefined : lookups.places.get(first.locationId);
  if (place === undefined) {
    throw new Error(`Put-away row ${group.rowKey} sits at a place that was not found.`);
  }
  return { group, place, contents: contentsOf(group.keys, lookups) };
}

function matchesSearch(described: DescribedGroup, search: string): boolean {
  const needle = search.toLowerCase();
  const texts = [
    described.place.code,
    described.group.unit?.code ?? '',
    ...described.contents.flatMap(({ item, lot }) => [item.code, item.name, lot?.code ?? '']),
  ];
  return texts.some((text) => text.toLowerCase().includes(needle));
}

function toRow(described: DescribedGroup, lastMovementAt: Date) {
  const { group, place, contents } = described;
  const shown = putAwayQueueLimits.contentsMax;
  const base = {
    rowKey: group.rowKey,
    bucket: group.bucket,
    location: { id: place.id, code: place.code, path: place.path },
    contents: contents.slice(0, shown).map(({ item, lot, quantity }) => ({
      item: { id: item.id, code: item.code, name: item.name },
      lot: lot === null ? null : { id: lot.id, code: lot.code },
      quantity,
    })),
    contentsMore: Math.max(contents.length - shown, 0),
    lastMovementAt: lastMovementAt.toISOString(),
  };
  const [first] = group.keys;
  if (group.unit === null) {
    return { kind: 'stock_line', stockKeyId: first?.stockKeyId, ...base };
  }
  const { id, code, typeKey } = group.unit;
  return {
    kind: 'handling_unit',
    handlingUnit: { id, code, typeKey },
    unitCount: group.unitCount,
    ...base,
  };
}

function lastMovementOf(described: DescribedGroup, latest: ReadonlyMap<string, Date>): Date {
  const instants = described.group.keys.flatMap((key) => latest.get(key.stockKeyId) ?? []);
  const newest = instants.reduce<Date | null>(
    (best, instant) => (best === null || instant > best ? instant : best),
    null,
  );
  if (newest === null) {
    throw new Error(`Put-away row ${described.group.rowKey} has a balance but no movement.`);
  }
  return newest;
}

/**
 * The put-away queue: stock waiting at receiving and quality places, one row per outermost
 * handling unit or per loose stock key, in one bucket, ordered by row key. The page statements
 * are one driving query, one climb level per unit depth (at most five) and id lookups, so
 * their number does not grow with the rows.
 */
export async function readPutAwayQueue(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  query: unknown,
): Promise<PutAwayQueuePage> {
  const parsed = parseQuery(putAwayQueueQuerySchema, query);
  const { search } = parsed;
  const after = decodeIdCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const keys = await findPutAwayKeys(tx);
    const units = await readUnitsAndParents(tx, uniqueIds(keys.map((key) => key.handlingUnitId)));
    const groups = groupKeys(keys, units);
    const ahead = groups
      .filter((group) => group.bucket === parsed.bucket)
      .filter((group) => after === undefined || group.rowKey > after)
      .sort((left, right) => compareText(left.rowKey, right.rowKey));
    // A search needs every row's names; without one, one row past the page is enough.
    const wanted = search === undefined ? ahead.slice(0, parsed.pageSize + 1) : ahead;
    const lookups = await loadLookups(tx, ports, wanted);
    const described = wanted.map((group) => describeGroup(group, lookups));
    const matched =
      search === undefined
        ? described
        : described.filter((candidate) => matchesSearch(candidate, search));
    const page = matched.slice(0, parsed.pageSize);
    const latest = await lastMovementsForKeys(
      tx,
      page.flatMap(({ group }) => group.keys.map((key) => key.stockKeyId)),
    );
    const last = page[page.length - 1];
    return putAwayQueuePageSchema.parse({
      rows: page.map((row) => toRow(row, lastMovementOf(row, latest))),
      nextPageToken:
        matched.length > parsed.pageSize && last !== undefined
          ? encodeIdCursor(last.group.rowKey)
          : null,
      counts: countByBucket(groups),
    });
  });
}
