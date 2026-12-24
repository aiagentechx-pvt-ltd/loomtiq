import { describe, expect, it } from 'vitest';
import * as contracts from '../src';
import {
  actionableDeliveryStatuses,
  deliveryDetailSchema,
  deliveryRowSchema,
  deliveryStatuses,
  errorQueueStatuses,
  runKinds,
  runsSchema,
  errorClasses,
  attemptSchema,
  ignoreDeliverySchema,
  integrationOperationErrors,
  markPostedManuallySchema,
  retryDeliveriesSchema,
  stockCheckSchema,
  stockSnapshotFieldsSchema,
} from '../src/integration-operations';
import { outboundRecordSchema } from '../src/integration-records';

const idOf = (n: number) => `0199b2a0-7c31-7abc-8def-${String(n).padStart(12, '0')}`;
const command = '0199b2a0-7c31-7abc-8def-000000000001';
const kilos = { value: '6.000000', unit: 'KGM' };

const row = {
  deliveryId: idOf(10),
  connection: { id: idOf(11), name: 'Connection A' },
  flowKey: 'goods_receipt',
  movementId: idOf(12),
  documentCode: 'GR-00001',
  businessDate: '2026-12-21',
  status: 'queued',
  errorClass: null,
  message: null,
  dataTries: 0,
  transientFailures: 0,
  attemptCount: 0,
  queuedAt: '2026-12-21T09:30:00.000Z',
  lastAttemptAt: null,
  nextAttemptAt: null,
};

const record = {
  kind: 'goods_receipt',
  movementId: idOf(12),
  commandId: command,
  branch: { id: idOf(13), code: 'BR-A' },
  businessDate: '2026-12-21',
  occurredAt: '2026-12-21T09:30:00.000Z',
  reversalOf: null,
  goodsReceipt: { id: idOf(14), number: 'GR-00001' },
  supplier: { id: idOf(15), code: 'SUP-A' },
  lines: [
    {
      lineNumber: 1,
      item: { id: idOf(16), code: 'item_a' },
      variant: null,
      quantity: kilos,
      baseQuantity: kilos,
      lotCode: null,
      owner: { kind: 'own', party: null },
      toLocation: { id: idOf(17), code: 'LOC-A' },
      status: 'available',
      purchaseOrder: null,
    },
  ],
};

const attempt = (n: number, outcome: string, errorClass: string | null) => ({
  attemptNumber: n,
  runId: idOf(20 + n),
  trigger: n === 1 ? 'first_try' : 'retry',
  startedAt: '2026-12-21T09:31:00.000Z',
  finishedAt: '2026-12-21T09:31:05.000Z',
  outcome,
  errorClass,
  message: errorClass === null ? null : 'Unit KGM is not mapped.',
  sandbox: false,
});

const detail = {
  ...row,
  status: 'delivered',
  attemptCount: 2,
  record,
  externalReference: {
    system: 'file',
    documentNumber: null,
    year: null,
    lines: [{ lineNumber: 1, externalLine: '10' }],
    unitMappingsVersion: 3,
    sandbox: true,
  },
  closedBy: null,
  closeReason: null,
  attempts: [attempt(1, 'failed', 'system_down'), attempt(2, 'delivered', null)],
};

const check = {
  checkId: idOf(30),
  connectionId: idOf(11),
  snapshot: { id: idOf(31), takenAt: '2026-12-21T08:00:00.000Z', rowCount: 4 },
  checkedAt: '2026-12-21T09:00:00.000Z',
  trigger: 'person',
  totals: {
    compared: 4,
    matched: 3,
    mismatched: 1,
    inFlight: 0,
    unitDiffers: 0,
    onlyHere: 0,
    onlyThere: 0,
  },
  rows: [
    {
      itemCode: 'item_a',
      locationCode: 'LOC-A',
      here: kilos,
      there: { value: '8.000000', unit: 'KGM' },
      difference: { value: '-2.000000', unit: 'KGM' },
      result: 'mismatched',
    },
  ],
};

describe('INT-T04 operations contract', () => {
  it.each(deliveryStatuses.map((status) => [status]))(
    'INT-T04 TC1 accepts a delivery row in status %s',
    (status) => {
      expect(deliveryRowSchema.parse({ ...row, status }).status).toBe(status);
    },
  );

  it('INT-T04 TC1 lists the retry, ignore and mark-posted statuses', () => {
    expect([...actionableDeliveryStatuses]).toEqual(['error', 'held', 'waiting']);
    expect(integrationOperationErrors.deliveryNotOpen.message).toMatch(/error, held or waiting/);
  });

  it('INT-T04 TC1 accepts a waiting row with its next attempt time and a detail with two attempts', () => {
    const waiting = {
      ...row,
      status: 'waiting',
      transientFailures: 2,
      nextAttemptAt: '2026-12-21T10:00:00.000Z',
    };
    expect(deliveryRowSchema.parse(waiting).nextAttemptAt).toBe('2026-12-21T10:00:00.000Z');
    const parsed = deliveryDetailSchema.parse(detail);
    expect(parsed.attempts).toHaveLength(2);
    expect(parsed.record?.kind).toBe('goods_receipt');
    expect(outboundRecordSchema.parse(record).kind).toBe('goods_receipt');
  });

  it('#498 TC4 accepts the detail of a delivery whose record could not be built', () => {
    expect(deliveryDetailSchema.parse({ ...detail, record: null }).record).toBeNull();
  });

  it('INT-T04 TC1 requires the sandbox mark on an external reference', () => {
    const { sandbox: _sandbox, ...unmarked } = detail.externalReference;
    const result = deliveryDetailSchema.safeParse({ ...detail, externalReference: unmarked });
    expect(result.error?.issues[0]?.path).toEqual(['externalReference', 'sandbox']);
  });

  it('INT-T04 TC1 accepts a null mapping version and requires the sandbox mark on an attempt', () => {
    const marked = { ...detail.externalReference, unitMappingsVersion: null };
    expect(
      deliveryDetailSchema.parse({ ...detail, externalReference: marked }).externalReference,
    ).toEqual(marked);
    const { sandbox: _sandbox, ...unmarked } = attempt(1, 'failed', null);
    expect(attemptSchema.safeParse(unmarked).error?.issues[0]?.path).toEqual(['sandbox']);
  });

  const runBase = {
    runId: idOf(40),
    connection: { id: idOf(11), name: 'Connection A' },
    kind: 'send',
    startedAt: '2026-12-21T09:30:00.000Z',
    finishedAt: '2026-12-21T09:31:00.000Z',
    read: 5,
    sent: 3,
    failed: 1,
    notRouted: 1,
  };

  it('INT-T04 TC1 accepts a finished run and an open run per connection', () => {
    expect([...runKinds]).toEqual(['send', 'stock_check']);
    expect(runsSchema.parse({ rows: [runBase] }).rows).toHaveLength(1);
    const open = runsSchema.parse({
      rows: [{ ...runBase, kind: 'stock_check', finishedAt: null }],
    });
    expect(open.rows[0]?.finishedAt).toBeNull();
  });

  it('INT-T04 TC1 names the error queue as error and held', () => {
    expect([...errorQueueStatuses]).toEqual(['error', 'held']);
  });

  const retryIds = (n: number) => Array.from({ length: n }, (_, i) => idOf(100 + i));
  const refused = [
    [
      'retry with no ids',
      retryDeliveriesSchema,
      { commandId: command, deliveryIds: [] },
      ['deliveryIds'],
    ],
    [
      'retry with 101 ids',
      retryDeliveriesSchema,
      { commandId: command, deliveryIds: retryIds(101) },
      ['deliveryIds'],
    ],
    [
      'ignore with a blank reason',
      ignoreDeliverySchema,
      { commandId: command, deliveryId: idOf(10), reason: '   ' },
      ['reason'],
    ],
    [
      'mark posted with no number',
      markPostedManuallySchema,
      { commandId: command, deliveryId: idOf(10) },
      ['documentNumber'],
    ],
    [
      'mark posted with a blank number',
      markPostedManuallySchema,
      { commandId: command, deliveryId: idOf(10), documentNumber: '   ' },
      ['documentNumber'],
    ],
    [
      'a run with no read count',
      runsSchema,
      { rows: [{ ...runBase, read: undefined }] },
      ['rows', 0, 'read'],
    ],
    [
      'an attempt with a class not in the list',
      attemptSchema,
      { ...attempt(1, 'failed', 'unavailable') },
      ['errorClass'],
    ],
    [
      'a row with a status not in the list',
      deliveryRowSchema,
      { ...row, status: 'failed' },
      ['status'],
    ],
    [
      'a row with an error class not in the list',
      deliveryRowSchema,
      { ...row, errorClass: 'unavailable' },
      ['errorClass'],
    ],
  ] as const;

  it.each(refused.map(([name, ...rest]) => [name, rest] as const))(
    'INT-T04 TC2 refuses %s',
    (_name, [schema, input, path]) => {
      const result = schema.safeParse(input);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(path);
    },
  );

  it('INT-T04 TC2 accepts 100 ids and the section 10 error classes', () => {
    expect(
      retryDeliveriesSchema.safeParse({ commandId: command, deliveryIds: retryIds(100) }).success,
    ).toBe(true);
    expect([...errorClasses]).toEqual([
      'data',
      'period_closed',
      'throttled',
      'system_down',
      'unknown_outcome',
    ]);
    expect(
      markPostedManuallySchema.parse({
        commandId: command,
        deliveryId: idOf(10),
        documentNumber: 'DOC-1',
      }).year,
    ).toBeNull();
  });

  it('INT-T04 TC3 accepts a stock check row with a negative difference', () => {
    expect(stockCheckSchema.parse(check).rows[0]?.difference?.value).toBe('-2.000000');
  });

  it('#499 TC3 accepts stock here that is below zero', () => {
    const below = { ...check.rows[0], here: { value: '-1.000000', unit: 'KGM' } };
    expect(stockCheckSchema.safeParse({ ...check, rows: [below] }).success).toBe(true);
  });

  const badChecks = [
    ['a matched row', { ...check.rows[0], result: 'matched' }, ['rows', 0, 'result']],
    ['a quantity sent as a number', { ...check.rows[0], here: 6 }, ['rows', 0, 'here']],
    [
      'a negative quantity in the file',
      { ...check.rows[0], there: { value: '-1.000000', unit: 'KGM' } },
      ['rows', 0, 'there', 'value'],
    ],
  ] as const;

  it.each(badChecks)('INT-T04 TC3 refuses %s', (_name, badRow, path) => {
    const result = stockCheckSchema.safeParse({ ...check, rows: [badRow] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(path);
  });

  it('INT-T04 TC4 refuses a taken-at date with no time', () => {
    const result = stockSnapshotFieldsSchema.safeParse({
      commandId: command,
      takenAt: '2026-12-21',
    });
    expect(result.error?.issues[0]?.path).toEqual(['takenAt']);
    expect(
      stockSnapshotFieldsSchema.safeParse({
        commandId: command,
        takenAt: '2026-12-21T08:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('INT-T04 index exports the operations contract', () => {
    expect(contracts.deliveryRowSchema).toBe(deliveryRowSchema);
    expect(contracts.stockCheckSchema).toBe(stockCheckSchema);
    expect(contracts.integrationOperationErrors.noSnapshot.code).toBe('stock_snapshot_missing');
  });
});
