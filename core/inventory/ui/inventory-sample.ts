import {
  movementViewSchema,
  putAwayBuckets,
  putAwayQueueRowSchema,
  type LedgerRow,
  type MovementLine,
  type MovementView,
  type PlaceRack,
  type PutAwayBucket,
  type PutAwayQueueRow,
  type Quantity,
  type StockAttribute,
  type StockLine,
  type StockStateLabel,
} from '@loomtiq/contracts';

/** The data behind `MemoryInventoryReadApi`. Neutral words only: core knows no industry. */
export interface InventorySample {
  labels: readonly StockStateLabel[];
  lines: readonly StockLine[];
  /** Newest first, keyed by stock key id. */
  ledger: Readonly<Record<string, readonly LedgerRow[]>>;
  /** Newest first, with every line; the memory api pages the lines. */
  movements: readonly MovementView[];
  /** The put-away queue, in row order; the memory api filters it by bucket. */
  putAwayQueue: readonly PutAwayQueueRow[];
  /** Each rack with every place on it; the memory api answers with the rack that holds the place asked for. None when left out. */
  placeRacks?: readonly PlaceRack[];
}

const SAMPLE_LINE_COUNT = 60;
const LARGE_MOVEMENT_LINE_COUNT = 120;
const RECEIPT_LINE_COUNT = 3;

const idKind = {
  line: 1,
  item: 2,
  location: 3,
  variant: 4,
  lot: 5,
  handlingUnit: 6,
  segment: 7,
  movement: 8,
  user: 9,
  document: 10,
  movementLine: 11,
  putAwayPlace: 12,
  // 77 matches the place ids of the web fixtures and the Storybook stories.
  storagePlace: 77,
} as const;

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const labels: readonly StockStateLabel[] = [
  { key: 'available', label: 'Available', tone: 'teal', order: 0 },
  { key: 'quality_pending', label: 'Quality pending', tone: 'amber', order: 1 },
  { key: 'quality_hold', label: 'On hold', tone: 'orange', order: 2 },
  { key: 'blocked', label: 'Blocked', tone: 'rose', order: 3 },
];

const items = [
  { code: 'ITEM-100', name: 'Packing film', unit: 'MTR' },
  { code: 'ITEM-200', name: 'Corrugated board', unit: 'PCE' },
  { code: 'ITEM-300', name: 'Steel wire', unit: 'KGM' },
  { code: 'ITEM-400', name: 'Label stock', unit: 'MTR' },
] as const;

const locations = [
  { code: 'WH-A1', type: 'bin', path: 'Main warehouse / A1' },
  { code: 'WH-B1', type: 'bin', path: 'Main warehouse / B1' },
  { code: 'QC-1', type: 'zone', path: 'Inspection / QC-1' },
] as const;

const statuses = ['available', 'quality_hold', 'blocked', 'damaged'] as const;

const statusReasons = {
  available: null,
  quality_hold: 'Awaiting inspection',
  blocked: 'Blocked by the planner',
  damaged: 'Damaged in handling',
} as const satisfies Record<StockLine['status'], string | null>;

function stateKeyOf(status: StockLine['status'], index: number): string {
  if (status === 'available') {
    return index % 8 === 0 ? 'quality_pending' : 'available';
  }
  return status === 'quality_hold' ? 'quality_hold' : 'blocked';
}

function attributes(source: StockAttribute['source']): StockAttribute[] {
  return [
    { code: 'length', value: source === 'supplier' ? '50.000' : '49.800', unit: 'MTR', source },
    { code: 'width', value: '1.500', unit: 'MTR', source },
    { code: 'grade', value: 'A', source },
  ];
}

function stockLine(index: number): StockLine {
  const item = items[Math.floor(index / 4) % items.length] ?? items[0];
  const location = locations[index % locations.length] ?? locations[0];
  const status = statuses[index % statuses.length] ?? statuses[0];
  const onHand: Quantity = { value: `${10 + index}.500`, unit: item.unit };
  const hasReservation = index % 5 !== 0;
  const variantNumber = index % 6;
  return {
    stockKeyId: sampleId(idKind.line, index),
    item: { id: sampleId(idKind.item, index % items.length), code: item.code, name: item.name },
    variant:
      index % 2 === 0
        ? null
        : {
            id: sampleId(idKind.variant, variantNumber),
            code: `V-${variantNumber}`,
            label: `Variant ${variantNumber}`,
          },
    location: { id: sampleId(idKind.location, index % locations.length), ...location },
    status,
    statusReason: statusReasons[status],
    stateKey: stateKeyOf(status, index),
    segment:
      index % 10 === 0 ? { id: sampleId(idKind.segment, 1), code: 'SEG-1', kind: 'order' } : null,
    onHand,
    reserved: hasReservation ? { value: '0', unit: item.unit } : null,
    availableToPromise: hasReservation ? onHand : null,
    lot:
      index % 3 === 2
        ? null
        : {
            id: sampleId(idKind.lot, index),
            code: `LOT-${index}`,
            attributes: attributes('supplier'),
          },
    handlingUnit:
      index % 2 === 1
        ? null
        : {
            id: sampleId(idKind.handlingUnit, index),
            code: `HU-${index}`,
            typeKey: index % 4 === 0 ? 'box' : 'pallet',
            attributes: attributes('measured'),
          },
    lastMovementAt: `2026-11-${String(1 + (index % 24)).padStart(2, '0')}T09:00:00.000Z`,
  };
}

interface LedgerRowSource {
  line: StockLine;
  lineIndex: number;
  /** Day of November 2026, 1 for the oldest movement. */
  day: number;
}

function ledgerRow(source: LedgerRowSource, change: Partial<LedgerRow>): LedgerRow {
  const { line, lineIndex, day } = source;
  const place = { locationId: line.location.id, code: line.location.code, status: line.status };
  const dayText = String(day).padStart(2, '0');
  return {
    movementId: sampleId(idKind.movement, lineIndex * 10 + day),
    lineId: line.stockKeyId,
    movementType: 'receipt',
    postedAt: `2026-11-${dayText}T08:00:00.000Z`,
    businessDate: `2026-11-${dayText}`,
    from: place,
    to: place,
    quantity: line.onHand,
    baseQuantity: line.onHand,
    direction: 'in',
    reasonCode: null,
    sourceDocument: {
      type: 'receipt_note',
      id: sampleId(idKind.document, lineIndex),
      code: `RN-${lineIndex}`,
    },
    postedBy: { id: sampleId(idKind.user, 1), name: 'Store keeper' },
    reversalOf: null,
    ...change,
  };
}

/** Newest first: a receipt, a transfer and, on every seventh line, a reversal of the transfer. */
function ledgerRows(line: StockLine, lineIndex: number): LedgerRow[] {
  const receipt = ledgerRow({ line, lineIndex, day: 1 }, {});
  const transfer = ledgerRow(
    { line, lineIndex, day: 2 },
    {
      movementType: 'transfer',
      quantity: { value: '1.000', unit: line.onHand.unit },
      baseQuantity: { value: '1.000', unit: line.onHand.unit },
      direction: 'out',
      sourceDocument: null,
    },
  );
  if (lineIndex % 7 !== 1) {
    return [transfer, receipt];
  }
  const reversal = ledgerRow(
    { line, lineIndex, day: 3 },
    {
      movementType: 'transfer',
      quantity: { value: '1.000', unit: line.onHand.unit },
      baseQuantity: { value: '1.000', unit: line.onHand.unit },
      reasonCode: 'entered_in_error',
      sourceDocument: null,
      reversalOf: transfer.movementId,
    },
  );
  return [reversal, transfer, receipt];
}

/** One movement of 120 lines, one reversal of it and one small receipt, for screens and paging tests. */
export const movementSampleIds = {
  receipt: sampleId(idKind.movement, 901),
  large: sampleId(idKind.movement, 902),
  reversal: sampleId(idKind.movement, 903),
} as const;

function placeOf(line: StockLine) {
  return { locationId: line.location.id, code: line.location.code, status: line.status };
}

/** Each line moves one place along the sample stock. A reversal has the same lines with from and to swapped; quantities stay positive. */
function movementLines(
  sampleLines: readonly StockLine[],
  count: number,
  direction: 'forward' | 'reversed',
): MovementLine[] {
  return Array.from({ length: count }, (_, index) => {
    const line = sampleLines[index % sampleLines.length] ?? sampleLines[0];
    const next = sampleLines[(index + 1) % sampleLines.length] ?? sampleLines[0];
    if (line === undefined || next === undefined) {
      throw new Error('The sample stock has no lines to move.');
    }
    const moved: Quantity = { value: '1.000', unit: line.onHand.unit };
    const [from, to] = [placeOf(line), placeOf(next)];
    return {
      lineId: sampleId(idKind.movementLine, index + (direction === 'forward' ? 0 : 1000)),
      lineNumber: index + 1,
      item: line.item,
      variant: line.variant,
      from: direction === 'forward' ? from : to,
      to: direction === 'forward' ? to : from,
      quantity: moved,
      baseQuantity: moved,
    };
  });
}

function sampleMovements(sampleLines: readonly StockLine[]): MovementView[] {
  const postedBy = { id: sampleId(idKind.user, 1), name: 'Store keeper' };
  const shared = { postedBy, note: null, nextPageToken: null, reversalOf: null, reasonCode: null };
  const reversal: MovementView = {
    ...shared,
    movementId: movementSampleIds.reversal,
    movementType: 'transfer',
    postedAt: '2026-11-05T08:00:00.000Z',
    businessDate: '2026-11-05',
    reasonCode: 'entered_in_error',
    sourceDocument: null,
    reversalOf: movementSampleIds.large,
    lineCount: LARGE_MOVEMENT_LINE_COUNT,
    lines: movementLines(sampleLines, LARGE_MOVEMENT_LINE_COUNT, 'reversed'),
  };
  const large: MovementView = {
    ...shared,
    movementId: movementSampleIds.large,
    movementType: 'transfer',
    postedAt: '2026-11-04T08:00:00.000Z',
    businessDate: '2026-11-04',
    sourceDocument: null,
    lineCount: LARGE_MOVEMENT_LINE_COUNT,
    lines: movementLines(sampleLines, LARGE_MOVEMENT_LINE_COUNT, 'forward'),
  };
  const receipt: MovementView = {
    ...shared,
    movementId: movementSampleIds.receipt,
    movementType: 'receipt',
    postedAt: '2026-11-01T08:00:00.000Z',
    businessDate: '2026-11-01',
    sourceDocument: { type: 'receipt_note', id: sampleId(idKind.document, 901), code: 'RN-901' },
    lineCount: RECEIPT_LINE_COUNT,
    lines: movementLines(sampleLines, RECEIPT_LINE_COUNT, 'forward'),
  };
  return [reversal, large, receipt].map((movement) => movementViewSchema.parse(movement));
}

const putAwayPlaces = [
  { id: sampleId(idKind.putAwayPlace, 1), code: 'RCV-1', path: 'Receiving / RCV-1' },
  { id: sampleId(idKind.putAwayPlace, 2), code: 'QC-1', path: 'Inspection / QC-1' },
] as const;

const putAwayRowsPerBucket: Readonly<Record<PutAwayBucket, number>> = {
  released: 6,
  to_inspection: 2,
  qc_hold: 2,
};

/** Released rows sit at either place, to_inspection at the receiving place and qc_hold at the inspection place. */
function putAwayPlaceOf(bucket: PutAwayBucket, index: number) {
  if (bucket === 'to_inspection') {
    return putAwayPlaces[0];
  }
  if (bucket === 'qc_hold') {
    return putAwayPlaces[1];
  }
  return putAwayPlaces[Math.floor(index / 2) % putAwayPlaces.length] ?? putAwayPlaces[0];
}

function putAwayContent(index: number, offset: number) {
  const itemNumber = (index + offset) % items.length;
  const item = items[itemNumber] ?? items[0];
  return {
    item: { id: sampleId(idKind.item, itemNumber), code: item.code, name: item.name },
    lot:
      (index + offset) % 3 === 2
        ? null
        : { id: sampleId(idKind.lot, index * 10 + offset), code: `LOT-${index}-${offset}` },
    quantity: { value: `${10 + index + offset}.500000`, unit: item.unit },
  };
}

/** Even rows are handling units and odd rows are loose lines of the sample stock. A unit row that has more contents than it shows holds three. */
function putAwayRow(bucket: PutAwayBucket, index: number): PutAwayQueueRow {
  const hasMoreContents = index % 2 === 0 && index % 3 === 0;
  const base = {
    bucket,
    location: putAwayPlaceOf(bucket, index),
    contents: Array.from({ length: hasMoreContents ? 3 : 1 }, (_, offset) =>
      putAwayContent(index, offset),
    ),
    lastMovementAt: `2026-11-${String(1 + (index % 24)).padStart(2, '0')}T09:00:00.000Z`,
  };
  if (index % 2 === 1) {
    const stockKeyId = sampleId(idKind.line, index);
    return {
      ...base,
      kind: 'stock_line',
      rowKey: `stock_line:${stockKeyId}`,
      contentsMore: 0,
      stockKeyId,
    };
  }
  const unitId = sampleId(idKind.handlingUnit, index);
  return {
    ...base,
    kind: 'handling_unit',
    rowKey: `handling_unit:${unitId}`,
    contentsMore: hasMoreContents ? 2 : 0,
    handlingUnit: { id: unitId, code: `PAL-${index}`, typeKey: 'pallet' },
    unitCount: hasMoreContents ? 2 : 1,
  };
}

function buildPutAwayQueue(): PutAwayQueueRow[] {
  return putAwayBuckets
    .flatMap((bucket) => Array.from({ length: putAwayRowsPerBucket[bucket] }, () => bucket))
    .map((bucket, index) => putAwayQueueRowSchema.parse(putAwayRow(bucket, index)));
}

const RACK_PLACE_COUNT = 10;
const lockedRackPlace = 9;
const usedRackPlaces: readonly number[] = [2, 7, 10];

function buildPlaceRack(): PlaceRack {
  const places = Array.from({ length: RACK_PLACE_COUNT }, (_, index) => {
    const number = index + 1;
    return {
      id: sampleId(idKind.storagePlace, number),
      code: `STO-A${number}`,
      name: `Storage place A${number}`,
      occupancy: usedRackPlaces.includes(number) ? ('in_use' as const) : ('empty' as const),
      lockedForCount: number === lockedRackPlace,
    };
  });
  return {
    rack: {
      id: sampleId(idKind.location, 900),
      code: 'RACK-A',
      name: 'Rack A',
      path: 'Main warehouse / RACK-A',
      parentName: 'Main warehouse',
    },
    places,
  };
}

function buildSample(): InventorySample {
  const lines = Array.from({ length: SAMPLE_LINE_COUNT }, (_, index) => stockLine(index));
  const ledger = Object.fromEntries(
    lines.map((line, index) => [line.stockKeyId, ledgerRows(line, index)]),
  );
  return {
    labels,
    lines,
    ledger,
    movements: sampleMovements(lines),
    putAwayQueue: buildPutAwayQueue(),
    placeRacks: [buildPlaceRack()],
  };
}

export const inventorySample: InventorySample = buildSample();
