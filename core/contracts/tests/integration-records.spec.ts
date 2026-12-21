import { describe, expect, it } from 'vitest';
import * as contracts from '../src';
import {
  adjustmentDirections,
  outboundRecordKinds,
  outboundRecordSchema,
} from '../src/integration-records';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const otherId = '0199b2a0-7c31-7abc-8def-000000000011';
const idOf = (n: number) => `0199b2a0-7c31-7abc-8def-${String(n).padStart(12, '0')}`;
const seen: string[] = [];
const ref = (code: string) => {
  if (!seen.includes(code)) seen.push(code);
  return { id: idOf(100 + seen.indexOf(code)), code };
};
const kilos = { value: '6.000000', unit: 'KGM' };

const header = {
  movementId: id,
  commandId: id,
  branch: ref('BR-A'),
  businessDate: '2026-12-21',
  occurredAt: '2026-12-21T09:30:00.000Z',
  reversalOf: null,
};
const lineBase = {
  lineNumber: 1,
  item: ref('item_a'),
  variant: null,
  quantity: kilos,
  baseQuantity: kilos,
  lotCode: null,
  owner: { kind: 'own', party: null },
};

const goodsReceipt = {
  kind: 'goods_receipt',
  ...header,
  goodsReceipt: { id, number: 'GR-00001' },
  supplier: ref('SUP-A'),
  lines: [
    {
      ...lineBase,
      toLocation: ref('LOC-A'),
      status: 'available',
      purchaseOrder: { id, number: 'PO-00001', lineId: otherId },
    },
  ],
};
const productionIssue = {
  kind: 'production_issue',
  ...header,
  sourceDocument: { type: 'material_request', id, code: 'MR-00001' },
  lines: [
    { ...lineBase, fromLocation: ref('LOC-A'), toLocation: ref('LOC-B'), status: 'available' },
  ],
};
const transfer = {
  kind: 'transfer',
  ...header,
  lines: [
    { ...lineBase, fromLocation: ref('LOC-A'), toLocation: ref('LOC-B'), status: 'available' },
  ],
};
const adjustment = {
  kind: 'adjustment',
  ...header,
  reasonCode: 'count_difference',
  lines: [{ ...lineBase, location: ref('LOC-A'), status: 'available', direction: 'loss' }],
};
const statusChange = {
  kind: 'status_change',
  ...header,
  reasonCode: null,
  lines: [
    {
      ...lineBase,
      location: ref('LOC-A'),
      fromStatus: 'available',
      toStatus: 'quality_hold',
    },
  ],
};

const samples = [
  ['goods receipt', goodsReceipt],
  ['production issue', productionIssue],
  ['transfer', transfer],
  ['adjustment', adjustment],
  ['status change', statusChange],
  ['reversal', { ...transfer, reversalOf: otherId }],
] as const;

describe('INT-T02 outbound record shapes', () => {
  it.each(samples)('INT-T02 TC1 accepts a %s record', (_name, sample) => {
    const parsed = outboundRecordSchema.parse(sample);
    expect(outboundRecordKinds).toContain(parsed.kind);
  });

  it('INT-T02 TC1 has one sample for every kind', () => {
    const kinds = samples.map(([, sample]) => sample.kind);
    expect([...outboundRecordKinds].sort()).toEqual([...new Set(kinds)].sort());
    expect(adjustmentDirections).toEqual(['gain', 'loss']);
  });

  it('INT-T02 index exports every record schema', () => {
    expect(contracts.outboundRecordSchema).toBe(outboundRecordSchema);
    expect(contracts.outboundRecordKinds).toBe(outboundRecordKinds);
    expect(contracts.adjustmentDirections).toBe(adjustmentDirections);
    for (const name of [
      'goodsReceiptRecordSchema',
      'productionIssueRecordSchema',
      'transferRecordSchema',
      'adjustmentRecordSchema',
      'statusChangeRecordSchema',
    ] as const) {
      expect(contracts[name]).toBeDefined();
    }
  });

  const [receiptLine] = goodsReceipt.lines;
  const { lineId: _lineId, ...orderWithoutLine } = receiptLine.purchaseOrder;
  const { status: _receiptStatus, ...receiptLineWithoutStatus } = receiptLine;
  const [adjustmentLine] = adjustment.lines;
  const { direction: _direction, ...lineWithoutDirection } = adjustmentLine;
  const { kind: _ownerKind, ...ownerWithoutKind } = lineBase.owner;
  const transferLine = transfer.lines[0];
  const bad = [
    [
      'a quantity sent as a number',
      { ...transfer, lines: [{ ...transferLine, quantity: { value: 6, unit: 'KGM' } }] },
      ['lines', 0, 'quantity', 'value'],
    ],
    ['empty lines', { ...transfer, lines: [] }, ['lines']],
    [
      'an adjustment line with no direction',
      { ...adjustment, lines: [lineWithoutDirection] },
      ['lines', 0, 'direction'],
    ],
    [
      'a status lost',
      { ...transfer, lines: [{ ...transferLine, status: 'lost' }] },
      ['lines', 0, 'status'],
    ],
    [
      'a business date with a time',
      { ...transfer, businessDate: '2026-12-21T09:30:00Z' },
      ['businessDate'],
    ],
    ['a kind of ship', { ...transfer, kind: 'ship' }, ['kind']],
    [
      'a receipt line with no order line id',
      { ...goodsReceipt, lines: [{ ...receiptLine, purchaseOrder: orderWithoutLine }] },
      ['lines', 0, 'purchaseOrder', 'lineId'],
    ],
    [
      'a receipt line with no status',
      { ...goodsReceipt, lines: [receiptLineWithoutStatus] },
      ['lines', 0, 'status'],
    ],
    [
      'a line whose owner kind is missing',
      { ...transfer, lines: [{ ...transferLine, owner: ownerWithoutKind }] },
      ['lines', 0, 'owner', 'kind'],
    ],
  ] as const;

  it.each(bad)('INT-T02 TC2 refuses %s', (_name, sample, path) => {
    const result = outboundRecordSchema.safeParse(sample);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(path);
  });

  it('INT-T02 TC3 holds no person or note key at any depth', () => {
    const forbidden = new Set(['postedBy', 'userId', 'note', 'actorId']);
    const keysOf = (value: unknown): string[] => {
      if (Array.isArray(value)) return value.flatMap(keysOf);
      if (typeof value !== 'object' || value === null) return [];
      return Object.entries(value).flatMap(([key, inner]) => [key, ...keysOf(inner)]);
    };
    const hasForbidden = (keys: string[]) => keys.filter((key) => forbidden.has(key));
    expect(hasForbidden(keysOf({ postedBy: { note: 1 } }))).toEqual(['postedBy', 'note']);
    for (const [, sample] of samples) expect(hasForbidden(keysOf(sample))).toEqual([]);
    const schemaKeys = keysOf(outboundRecordSchema.toJSONSchema());
    expect(hasForbidden(schemaKeys)).toEqual([]);
  });
});
