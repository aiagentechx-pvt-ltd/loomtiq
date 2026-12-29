import { addDecimal } from '@loomtiq/decimal';
import { memoryPage } from '@loomtiq/ui/form';
import {
  movementListQuerySchema,
  movementQuerySchema,
  movementSummarySchema,
  putAwayQueueQuerySchema,
  type HandlingUnitView,
  type HoldReasonList,
  type LedgerPage,
  type LedgerQuery,
  type MovementListQuery,
  type MovementPage,
  type MovementQuery,
  type MovementView,
  type NearlyFullPlaces,
  type PickOrder,
  type PickOrderQuery,
  type PickOrderRow,
  type PlaceRack,
  type PutAwayBucket,
  type PutAwayQueuePage,
  type PutAwayQueueQuery,
  type PutAwayQueueRow,
  type ScanReference,
  type ScanResult,
  type StockGroup,
  type StockGroupPage,
  type StockGroupQuery,
  type StockLine,
  type StockPage,
  type StockQuery,
  type StockStateLabels,
  type StockSummary,
  type StockSummaryQuery,
  type StockSummaryRow,
} from '@loomtiq/contracts';
import type { InventoryReadApi } from './inventory-read-api';
import { inventorySample, type InventorySample } from './inventory-sample';

function matches(line: StockLine, query: StockQuery): boolean {
  const search = query.search?.trim().toLowerCase() ?? '';
  const { item, lot, handlingUnit } = line;
  // A stock line does not name the units around its own, so only the server finds stock by an outer unit.
  const searched = [item.code, item.name, lot?.code ?? '', handlingUnit?.code ?? ''].some((text) =>
    text.toLowerCase().includes(search),
  );
  return (
    searched &&
    (query.locationId === undefined || line.location.id === query.locationId) &&
    (query.locationType === undefined || line.location.type === query.locationType) &&
    (query.status === undefined || line.status === query.status) &&
    (query.stateKey === undefined || line.stateKey === query.stateKey) &&
    (query.itemId === undefined || line.item.id === query.itemId) &&
    (query.lotId === undefined || line.lot?.id === query.lotId)
  );
}

/** Adds on-hand quantities per state and unit as exact decimals; units are never mixed. */
function summarize(lines: readonly StockLine[], query: StockSummaryQuery): StockSummary {
  const rowsByStateAndUnit = new Map<string, StockSummaryRow>();
  for (const line of lines) {
    if (query.locationId !== undefined && line.location.id !== query.locationId) {
      continue;
    }
    const key = JSON.stringify([line.stateKey, line.onHand.unit]);
    const row = rowsByStateAndUnit.get(key);
    rowsByStateAndUnit.set(key, {
      stateKey: line.stateKey,
      quantity: {
        value: row ? addDecimal(row.quantity.value, line.onHand.value) : line.onHand.value,
        unit: line.onHand.unit,
      },
      stockLineCount: (row?.stockLineCount ?? 0) + 1,
    });
  }
  return { rows: [...rowsByStateAndUnit.values()] };
}

function groupKeyOf(line: StockLine, groupBy: StockGroupQuery['groupBy']): string {
  if (groupBy === 'place') {
    return line.location.id;
  }
  return `${line.item.id}:${line.lot?.id ?? ''}`;
}

function addGroupQuantity(group: StockGroup, line: StockLine): void {
  const sameUnit = group.quantities.find((quantity) => quantity.unit === line.onHand.unit);
  if (sameUnit === undefined) {
    group.quantities.push({ ...line.onHand });
  } else {
    sameUnit.value = addDecimal(sameUnit.value, line.onHand.value);
  }
  group.stockLineCount += 1;
}

function groupOfLine(line: StockLine, groupBy: StockGroupQuery['groupBy']): StockGroup {
  if (groupBy === 'place') {
    return {
      groupBy: 'place',
      location: { id: line.location.id, code: line.location.code, path: line.location.path },
      quantities: [{ ...line.onHand }],
      stockLineCount: 1,
    };
  }
  return {
    groupBy: 'item_lot',
    item: line.item,
    lot: line.lot === null ? null : { id: line.lot.id, code: line.lot.code },
    quantities: [{ ...line.onHand }],
    stockLineCount: 1,
  };
}

function groupedStock(lines: readonly StockLine[], query: StockGroupQuery): StockGroup[] {
  const groups = new Map<string, StockGroup>();
  for (const line of lines) {
    if (!matches(line, query)) {
      continue;
    }
    const key = groupKeyOf(line, query.groupBy);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, groupOfLine(line, query.groupBy));
    } else {
      addGroupQuantity(group, line);
    }
  }
  return [...groups.values()];
}

function containsText(row: PutAwayQueueRow, search: string): boolean {
  const unitCode = row.kind === 'handling_unit' ? [row.handlingUnit.code] : [];
  const texts = [
    row.location.code,
    ...unitCode,
    ...row.contents.flatMap((content) => [
      content.item.code,
      content.item.name,
      ...(content.lot === null ? [] : [content.lot.code]),
    ]),
  ];
  return texts.some((text) => text.toLowerCase().includes(search.toLowerCase()));
}

function toPickOrderRow(line: StockLine): PickOrderRow {
  const { stockKeyId, handlingUnit, lot, onHand } = line;
  const facts = {
    lot: lot === null ? null : { id: lot.id, code: lot.code },
    expiryDate: lot?.expiryDate ?? null,
    onHand,
    belowMinimumLife: false,
  };
  if (handlingUnit === null) {
    return { kind: 'loose', stockKeyId, handlingUnit: null, ...facts };
  }
  const { id, code, typeKey } = handlingUnit;
  return { kind: 'unit', stockKeyId: null, handlingUnit: { id, code, typeKey }, ...facts };
}

/** What the code names on one stock line: its unit, its lot, its place. */
function referencesOn(line: StockLine, code: string): ScanReference[] {
  const { handlingUnit, lot, location, item } = line;
  const unit: ScanReference[] =
    handlingUnit?.code === code
      ? [
          {
            kind: 'handling_unit',
            handlingUnitId: handlingUnit.id,
            code,
            typeKey: handlingUnit.typeKey,
          },
        ]
      : [];
  const ownLot: ScanReference[] =
    lot?.code === code ? [{ kind: 'lot', lotId: lot.id, item, code, originLotCode: null }] : [];
  const place: ScanReference[] =
    location.path === code ? [{ kind: 'location', locationId: location.id, path: code }] : [];
  return [...unit, ...ownLot, ...place];
}

/** In-memory stock for the screen tests and for building screens before the backend exists. */
export class MemoryInventoryReadApi implements InventoryReadApi {
  constructor(private readonly sample: InventorySample = inventorySample) {}

  stockStateLabels(): Promise<StockStateLabels> {
    return Promise.resolve({ states: [...this.sample.labels] });
  }

  stockSummary(query: StockSummaryQuery): Promise<StockSummary> {
    return Promise.resolve(summarize(this.sample.lines, query));
  }

  stock(query: StockQuery): Promise<StockPage> {
    const found = this.sample.lines.filter((line) => matches(line, query));
    return Promise.resolve(memoryPage(found, query.pageToken, query.pageSize));
  }

  stockGroups(query: StockGroupQuery): Promise<StockGroupPage> {
    const groups = groupedStock(this.sample.lines, query);
    return Promise.resolve(memoryPage(groups, query.pageToken, query.pageSize));
  }

  stockLine(stockKeyId: string): Promise<StockLine | null> {
    const found = this.sample.lines.find((line) => line.stockKeyId === stockKeyId);
    return Promise.resolve(found ?? null);
  }

  /** A sample unit holds its stock lines and no other unit. */
  handlingUnit(handlingUnitId: string): Promise<HandlingUnitView | null> {
    const contents = this.sample.lines.filter((line) => line.handlingUnit?.id === handlingUnitId);
    const [first] = contents;
    if (!first?.handlingUnit) return Promise.resolve(null);
    const { id, code, typeKey, attributes } = first.handlingUnit;
    return Promise.resolve({
      id,
      code,
      typeKey,
      parent: null,
      location: first.location,
      attributes,
      children: [],
      contents,
      nestedContents: [],
    });
  }

  holdReasons(): Promise<HoldReasonList> {
    return Promise.resolve({
      reasons: [
        { code: 'damage_suspected', messageKey: 'sample.damage', label: 'Damage suspected' },
        { code: 'label_query', messageKey: 'sample.label', label: 'Label to be checked' },
      ],
    });
  }

  /** The item's available sample lines in sample order, by a policy that sets no order to follow. */
  pickOrder(query: PickOrderQuery): Promise<PickOrder> {
    const rows = this.sample.lines
      .filter((line) => line.item.id === query.itemId && line.status === 'available')
      .filter((line) => query.placeId === undefined || line.location.id === query.placeId)
      .map(toPickOrderRow);
    return Promise.resolve({ policy: { id: 'policy_a', version: 1 }, ordered: false, rows });
  }

  ledger(query: LedgerQuery): Promise<LedgerPage> {
    if (query.stockKeyId === undefined) {
      return Promise.reject(new Error('The sample ledger answers only queries by stockKeyId.'));
    }
    const rows = this.sample.ledger[query.stockKeyId] ?? [];
    return Promise.resolve(memoryPage(rows, query.pageToken, query.pageSize));
  }

  /** Pages the lines like the server does: the header repeats and the token is the offset of the next line. */
  movement(movementId: string, query: MovementQuery): Promise<MovementView | null> {
    const found = this.sample.movements.find((movement) => movement.movementId === movementId);
    if (found === undefined) {
      return Promise.resolve(null);
    }
    const { pageSize, pageToken } = movementQuerySchema.parse(query);
    const linePage = memoryPage(found.lines, pageToken, pageSize);
    return Promise.resolve({
      ...found,
      lines: linePage.rows,
      nextPageToken: linePage.nextPageToken,
    });
  }

  movements(query: MovementListQuery): Promise<MovementPage> {
    const { pageSize, pageToken, movementType, from, to } = movementListQuerySchema.parse(query);
    const summaries = this.sample.movements
      .filter((movement) => movementType === undefined || movement.movementType === movementType)
      .filter((movement) => from === undefined || movement.businessDate >= from)
      .filter((movement) => to === undefined || movement.businessDate <= to)
      .map((movement) => movementSummarySchema.parse(movement));
    return Promise.resolve(memoryPage(summaries, pageToken, pageSize));
  }

  /** Filters by bucket and search, then pages by offset. The counts ignore the search, as the heading count does. */
  putAwayQueue(query: PutAwayQueueQuery): Promise<PutAwayQueuePage> {
    const { bucket, search, pageSize, pageToken } = putAwayQueueQuerySchema.parse(query);
    const queue = this.sample.putAwayQueue;
    const inBucket = queue.filter((row) => row.bucket === bucket);
    const found =
      search === undefined ? inBucket : inBucket.filter((row) => containsText(row, search));
    const countOf = (name: PutAwayBucket) => queue.filter((row) => row.bucket === name).length;
    return Promise.resolve({
      ...memoryPage(found, pageToken, pageSize),
      counts: {
        released: countOf('released'),
        to_inspection: countOf('to_inspection'),
        qc_hold: countOf('qc_hold'),
      },
    });
  }

  /** The sample rack that holds the place; a place on no sample rack has no rack. */
  placeRack(locationId: string): Promise<PlaceRack> {
    const found = (this.sample.placeRacks ?? []).find((rack) =>
      rack.places.some((place) => place.id === locationId),
    );
    return Promise.resolve(found ?? { rack: null, places: [] });
  }

  /** The sample pack sets no percent, so no place is nearly full. */
  nearlyFullPlaces(): Promise<NearlyFullPlaces> {
    return Promise.resolve({ nearlyFullPercent: null, placeCount: 0, places: [] });
  }

  /** Finds a unit or lot by its code and a place by its path. The sample holds no GTIN, so an item is never found. */
  scan(scanned: string): Promise<ScanResult | null> {
    const found = this.sample.lines.flatMap((line) => referencesOn(line, scanned));
    const byIdentity = new Map(found.map((reference) => [JSON.stringify(reference), reference]));
    return Promise.resolve({ scanned, gs1Elements: null, references: [...byIdentity.values()] });
  }
}
