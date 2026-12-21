import type {
  DocumentHistoryRow,
  MaterialRequest,
  Quantity,
  RequestableItem,
} from '@loomtiq/contracts';

/** One stock line the sample can reserve from. Waiting stock is not issuable until inspection or put-away. */
export interface MaterialRequestSampleStock {
  stockKeyId: string;
  itemId: string;
  location: { id: string; code: string };
  free: Quantity;
  waiting: boolean;
}

/** The data behind `MemoryMaterialRequestApi`. Neutral words only: core knows no industry. */
export interface MaterialRequestSample {
  businessDate: string;
  requests: readonly MaterialRequest[];
  /** The items a new request may ask for, in code order. */
  items: readonly RequestableItem[];
  /** Oldest first, the order the sample allocates in. */
  stock: readonly MaterialRequestSampleStock[];
  /** Each request's changes by request id, newest first. A request with none has an empty history. */
  history: Readonly<Record<string, readonly DocumentHistoryRow[]>>;
}

const idKind = {
  request: 1,
  line: 2,
  item: 3,
  location: 4,
  stock: 5,
  user: 6,
  reservation: 7,
  movement: 8,
  history: 9,
  changeSet: 10,
} as const;

export function materialRequestSampleId(kind: keyof typeof idKind, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(idKind[kind]).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const itemA = { id: materialRequestSampleId('item', 1), code: 'ITEM-A', name: 'Item A' };
const itemB = { id: materialRequestSampleId('item', 2), code: 'ITEM-B', name: 'Item B' };
const binOne = { id: materialRequestSampleId('location', 1), code: 'BIN-1' };
const binTwo = { id: materialRequestSampleId('location', 2), code: 'BIN-2' };
const inspection = { id: materialRequestSampleId('location', 3), code: 'QC-1' };
const requestLineIdStride = 100;

function quantity(value: string, unit: string): Quantity {
  return { value, unit };
}

function sampleRequest(index: number, lines: readonly [typeof itemA, string, string][]) {
  const requestLines = lines.map(([item, requested, unit], position) => ({
    lineId: materialRequestSampleId('line', index * requestLineIdStride + position),
    lineNo: position + 1,
    item,
    variant: null,
    requested: quantity(requested, unit),
    allocated: quantity('0', unit),
    issued: quantity('0', unit),
    open: quantity(requested, unit),
  }));
  const request: MaterialRequest = {
    materialRequestId: materialRequestSampleId('request', index),
    number: `MR-${index}`,
    state: 'open',
    forDocument: { type: 'order', code: `ORD-${index}` },
    neededBy: '2026-12-14',
    toLocation: { id: materialRequestSampleId('location', 9), code: 'PRD-1' },
    lineCount: requestLines.length,
    raisedAt: '2026-12-10T09:00:00.000Z',
    raisedBy: { id: materialRequestSampleId('user', 1), name: 'Planner' },
    version: 1,
    note: null,
    lines: requestLines,
  };
  return request;
}

function historyChange(change: {
  index: number;
  action: DocumentHistoryRow['action'];
  occurredAt: string;
  fields: readonly [string, string | null, string | null][];
}): DocumentHistoryRow[] {
  const { index, action, occurredAt, fields } = change;
  return fields.map(([fieldName, before, after], position) => ({
    id: materialRequestSampleId('history', index * requestLineIdStride + position),
    changeSetId: materialRequestSampleId('changeSet', index),
    occurredAt,
    actorType: 'user',
    actorLabel: 'Planner',
    action,
    fieldName,
    before,
    after,
  }));
}

function sampleStock(
  index: number,
  stock: Omit<MaterialRequestSampleStock, 'stockKeyId' | 'waiting'> & { waiting?: boolean },
): MaterialRequestSampleStock {
  return { stockKeyId: materialRequestSampleId('stock', index), waiting: false, ...stock };
}

/** MR-1 can be covered from stock; MR-2 waits on inspection for item B and asks for more of item A than exists. */
export const materialRequestSample: MaterialRequestSample = {
  businessDate: '2026-12-11',
  items: [
    {
      itemId: itemA.id,
      code: itemA.code,
      name: itemA.name,
      baseUnit: 'MTR',
      variants: [],
      handlingUnitTracked: false,
    },
    {
      itemId: itemB.id,
      code: itemB.code,
      name: itemB.name,
      baseUnit: 'PCE',
      variants: [],
      handlingUnitTracked: false,
    },
  ],
  requests: [
    sampleRequest(1, [
      [itemA, '10', 'MTR'],
      [itemB, '2', 'PCE'],
    ]),
    sampleRequest(2, [
      [itemB, '5', 'PCE'],
      [itemA, '30', 'MTR'],
    ]),
  ],
  stock: [
    sampleStock(1, { itemId: itemA.id, location: binOne, free: quantity('12', 'MTR') }),
    sampleStock(2, { itemId: itemA.id, location: binTwo, free: quantity('4', 'MTR') }),
    sampleStock(3, { itemId: itemB.id, location: binOne, free: quantity('2', 'PCE') }),
    sampleStock(4, {
      itemId: itemB.id,
      location: inspection,
      free: quantity('10', 'PCE'),
      waiting: true,
    }),
  ],
  history: {
    [materialRequestSampleId('request', 2)]: [
      ...historyChange({
        index: 2,
        action: 'update',
        occurredAt: '2026-12-10T11:30:00.000Z',
        fields: [
          ['state', 'open', 'cancelled'],
          ['cancel_reason_code', null, 'no_longer_needed'],
        ],
      }),
      ...historyChange({
        index: 1,
        action: 'insert',
        occurredAt: '2026-12-10T09:00:00.000Z',
        fields: [
          ['number', null, 'MR-2'],
          ['state', null, 'open'],
          ['line_count', null, '2'],
        ],
      }),
    ],
  },
};
