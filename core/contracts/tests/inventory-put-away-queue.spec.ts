import * as contractsIndex from '../src/index';
import {
  putAwayBuckets,
  putAwayQueueLimits,
  putAwayQueuePageSchema,
  putAwayQueueQuerySchema,
  putAwayQueueRowSchema,
} from '../src/inventory-put-away-queue';
import { inventoryReadLimits, inventoryReadPaths } from '../src/inventory-read';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';

const content = {
  item: { id, code: 'item_a', name: 'Item A' },
  lot: { id: secondId, code: 'LOT-1' },
  quantity: { value: '10', unit: 'KGM' },
};

const rowBase = {
  rowKey: 'row-1',
  bucket: 'released' as const,
  location: { id, code: 'RCV-01', path: 'Main / Receiving / RCV-01' },
  contents: [content],
  contentsMore: 0,
  lastMovementAt: '2026-12-19T08:30:00.000Z',
};

const handlingUnitRow = {
  ...rowBase,
  kind: 'handling_unit' as const,
  handlingUnit: { id: secondId, code: 'HU-1', typeKey: 'pallet' },
  unitCount: 4,
};

const stockLineRow = { ...rowBase, kind: 'stock_line' as const, stockKeyId: secondId };

const counts = { released: 3, to_inspection: 2, qc_hold: 1 };

describe('put-away queue contract', () => {
  it('PUT-01 TC1 requires a bucket, defaults the page size to 50 and refuses above 500', () => {
    expect(putAwayBuckets).toEqual(['released', 'to_inspection', 'qc_hold']);
    expect(putAwayQueueQuerySchema.safeParse({}).success).toBe(false);
    expect(putAwayQueueQuerySchema.safeParse({ bucket: 'shipped' }).success).toBe(false);
    expect(putAwayQueueQuerySchema.parse({ bucket: 'qc_hold' }).pageSize).toBe(50);
    expect(putAwayQueueQuerySchema.safeParse({ bucket: 'released', pageSize: 500 }).success).toBe(
      true,
    );
    expect(putAwayQueueQuerySchema.safeParse({ bucket: 'released', pageSize: 501 }).success).toBe(
      false,
    );
  });

  it('PUT-01 TC2 refuses a search that is too long, blank or has a NUL', () => {
    const tooLong = 'a'.repeat(inventoryReadLimits.searchLengthMax + 1);
    expect(putAwayQueueQuerySchema.parse({ bucket: 'released', search: '  HU-1  ' }).search).toBe(
      'HU-1',
    );
    for (const search of [tooLong, '', '   ', 'HU\0-1']) {
      expect(putAwayQueueQuerySchema.safeParse({ bucket: 'released', search }).success).toBe(false);
    }
  });

  it('PUT-01 TC3 parses both row kinds and strips the fields of the other kind', () => {
    expect(putAwayQueueRowSchema.parse(handlingUnitRow).kind).toBe('handling_unit');
    expect(putAwayQueueRowSchema.parse({ ...stockLineRow, contents: [] }).kind).toBe('stock_line');
    expect(
      putAwayQueueRowSchema.parse({ ...stockLineRow, contents: [{ ...content, lot: null }] })
        .contents[0]?.lot,
    ).toBeNull();
    const unitWithStockKey = putAwayQueueRowSchema.parse({
      ...handlingUnitRow,
      stockKeyId: secondId,
    });
    expect(unitWithStockKey.kind).toBe('handling_unit');
    expect(unitWithStockKey).not.toHaveProperty('stockKeyId');
    const lineWithUnitCount = putAwayQueueRowSchema.parse({ ...stockLineRow, unitCount: 4 });
    expect(lineWithUnitCount).not.toHaveProperty('unitCount');
    const lineWithUnit = putAwayQueueRowSchema.parse({
      ...stockLineRow,
      handlingUnit: handlingUnitRow.handlingUnit,
    });
    expect(lineWithUnit).not.toHaveProperty('handlingUnit');
  });

  it('PUT-01 TC3 refuses a row that lacks its own kind fields, or has an unknown kind', () => {
    expect(
      putAwayQueueRowSchema.safeParse({ ...rowBase, kind: 'handling_unit', unitCount: 4 }).success,
    ).toBe(false);
    expect(
      putAwayQueueRowSchema.safeParse({
        ...rowBase,
        kind: 'handling_unit',
        handlingUnit: handlingUnitRow.handlingUnit,
      }).success,
    ).toBe(false);
    expect(putAwayQueueRowSchema.safeParse({ ...rowBase, kind: 'stock_line' }).success).toBe(false);
    expect(putAwayQueueRowSchema.safeParse({ ...stockLineRow, kind: 'pallet' }).success).toBe(
      false,
    );
    const tooMany = Array.from({ length: putAwayQueueLimits.contentsMax + 1 }, () => content);
    expect(putAwayQueueRowSchema.safeParse({ ...stockLineRow, contents: tooMany }).success).toBe(
      false,
    );
  });

  it('PUT-01 TC4 refuses a number quantity', () => {
    const numeric = { ...content, quantity: { value: 10, unit: 'KGM' } };
    expect(putAwayQueueRowSchema.safeParse({ ...stockLineRow, contents: [numeric] }).success).toBe(
      false,
    );
  });

  it('PUT-01 TC5 refuses missing or negative counts', () => {
    const page = { rows: [handlingUnitRow, stockLineRow], nextPageToken: null, counts };
    expect(putAwayQueuePageSchema.parse(page).counts.to_inspection).toBe(2);
    expect(putAwayQueuePageSchema.safeParse({ ...page, counts: { released: 3 } }).success).toBe(
      false,
    );
    expect(putAwayQueuePageSchema.safeParse({ rows: [], nextPageToken: null }).success).toBe(false);
    expect(
      putAwayQueuePageSchema.safeParse({ ...page, counts: { ...counts, qc_hold: -1 } }).success,
    ).toBe(false);
    expect(putAwayQueueRowSchema.safeParse({ ...handlingUnitRow, contentsMore: -1 }).success).toBe(
      false,
    );
  });

  it('PUT-01 TC6 serves the queue at its path and exports it from the index', () => {
    expect(inventoryReadPaths.putAwayQueue).toBe('/v1/inventory/put-away-queue');
    expect(contractsIndex.putAwayQueuePageSchema).toBe(putAwayQueuePageSchema);
    expect(contractsIndex.putAwayQueueQuerySchema).toBe(putAwayQueueQuerySchema);
  });
});
