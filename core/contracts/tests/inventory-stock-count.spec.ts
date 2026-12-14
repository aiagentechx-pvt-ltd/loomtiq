import { inventoryCommandLimits } from '../src/inventory-commands';
import {
  cancelStockCountCommandSchema,
  openStockCountCommandSchema,
  postStockCountResultSchema,
  recordCountedQuantitiesCommandSchema,
  stockCountErrors,
  stockCountLimits,
  stockCountMessages,
  stockCountReviewSchema,
  stockCountSheetSchema,
} from '../src/inventory-stock-count';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const thirdId = '0199b2a0-7c31-7abc-8def-000000000012';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const kilograms = { value: '2.5', unit: 'KGM' };

const openBody = {
  commandId: id,
  businessDate: '2026-12-14',
  locationIds: [id, secondId],
};

const recordBody = {
  commandId: id,
  businessDate: '2026-12-14',
  stockCountId: id,
  lines: [{ countLineId: id, counted: kilograms }],
};

const cancelBody = {
  commandId: id,
  businessDate: '2026-12-14',
  stockCountId: id,
  expectedVersion: 1,
  reasonCode: 'recount_needed',
};

type Failure = { error?: { issues: { path: PropertyKey[]; message: string }[] } };

const issuesOf = (result: Failure) => result.error?.issues ?? [];
const issuePaths = (result: Failure) => issuesOf(result).map((issue) => issue.path.join('.'));
const issueMessages = (result: Failure) => issuesOf(result).map((issue) => issue.message);

describe('stock count commands', () => {
  it('CNT-T00 TC1 accepts two places and defaults the item list to empty and blind to false', () => {
    const command = openStockCountCommandSchema.parse(openBody);
    expect(command.itemIds).toEqual([]);
    expect(command.blind).toBe(false);
  });

  const { businessDate: _omitted, ...withoutBusinessDate } = openBody;

  it.each([
    {
      name: 'no places',
      schema: openStockCountCommandSchema,
      body: { ...openBody, locationIds: [] },
      path: 'locationIds',
    },
    {
      name: '51 places',
      schema: openStockCountCommandSchema,
      body: {
        ...openBody,
        locationIds: Array.from(
          { length: stockCountLimits.placesMax + 1 },
          (_, index) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
        ),
      },
      path: 'locationIds',
    },
    {
      name: 'a repeated place',
      schema: openStockCountCommandSchema,
      body: { ...openBody, locationIds: [id, id] },
      path: 'locationIds',
      message: stockCountMessages.duplicatePlace,
    },
    {
      name: 'a repeated item',
      schema: openStockCountCommandSchema,
      body: { ...openBody, itemIds: [id, id] },
      path: 'itemIds',
      message: stockCountMessages.duplicateItem,
    },
    {
      name: 'a command id that is not UUIDv7',
      schema: openStockCountCommandSchema,
      body: { ...openBody, commandId: versionFourId },
      path: 'commandId',
    },
    {
      name: 'no businessDate',
      schema: openStockCountCommandSchema,
      body: withoutBusinessDate,
      path: 'businessDate',
    },
    {
      name: 'a counted quantity sent as a JavaScript number',
      schema: recordCountedQuantitiesCommandSchema,
      body: { ...recordBody, lines: [{ countLineId: id, counted: { value: 2.5, unit: 'KGM' } }] },
      path: 'lines.0.counted.value',
    },
    {
      name: 'a counted value of -1',
      schema: recordCountedQuantitiesCommandSchema,
      body: { ...recordBody, lines: [{ countLineId: id, counted: { value: '-1', unit: 'KGM' } }] },
      path: 'lines.0.counted.value',
    },
    {
      name: 'a repeated countLineId',
      schema: recordCountedQuantitiesCommandSchema,
      body: { ...recordBody, lines: [recordBody.lines[0], recordBody.lines[0]] },
      path: 'lines',
      message: stockCountMessages.duplicateLine,
    },
    {
      name: 'a cancel reason with capitals',
      schema: cancelStockCountCommandSchema,
      body: { ...cancelBody, reasonCode: 'Recount_Needed' },
      path: 'reasonCode',
    },
  ])('CNT-T00 TC2 refuses $name at the named field', ({ schema, body, path, message }) => {
    const result = schema.safeParse(body);
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain(path);
    if (message !== undefined) {
      expect(issueMessages(result)).toContain(message);
    }
  });

  it('CNT-T00 TC3 accepts a counted quantity of zero', () => {
    const result = recordCountedQuantitiesCommandSchema.safeParse({
      ...recordBody,
      lines: [{ countLineId: id, counted: { value: '0', unit: 'KGM' } }],
    });
    expect(result.success).toBe(true);
  });
});

describe('stock count reads', () => {
  const countFields = {
    stockCountId: id,
    number: 'CNT-00001',
    state: 'counting' as const,
    places: [{ id, code: 'STO-A1' }],
    itemCount: 0,
    lineCount: 1,
    countedLineCount: 0,
    openedOn: '2026-12-14',
    frozenAt: '2026-12-14T08:00:00.000Z',
    openedBy: { id, name: 'clerk@example.com' },
    version: 1,
    note: null,
    cancelReasonCode: null,
    postedOn: null,
    postedMovementIds: [],
  };
  const lineFields = {
    countLineId: id,
    lineNo: 1,
    place: { id, code: 'STO-A1' },
    item: { id, code: 'item_a', name: 'Item A' },
    variant: null,
    status: 'available' as const,
    statusReason: null,
    baseUnit: 'KGM',
    countedBy: null,
    countedAt: null,
  };
  const sheetLine = { ...lineFields, expected: null, counted: null };
  const sheet = (blind: boolean, lines: unknown[]) => ({ ...countFields, blind, lines });

  it('CNT-T00 TC4 refuses a blind sheet that shows an expected quantity', () => {
    const result = stockCountSheetSchema.safeParse(
      sheet(true, [sheetLine, { ...sheetLine, countLineId: secondId, expected: kilograms }]),
    );
    expect(result.success).toBe(false);
    expect(issueMessages(result)).toContain(stockCountMessages.blindHidesExpected);
  });

  it('CNT-T00 TC4 accepts a blind sheet of nulls and an open sheet with expected quantities', () => {
    expect(stockCountSheetSchema.safeParse(sheet(true, [sheetLine])).success).toBe(true);
    expect(
      stockCountSheetSchema.safeParse(sheet(false, [{ ...sheetLine, expected: kilograms }]))
        .success,
    ).toBe(true);
  });

  it('CNT-T00 TC5 accepts a review with a negative variance', () => {
    const review = {
      ...countFields,
      blind: true,
      state: 'review' as const,
      varianceLineCount: 1,
      lines: [
        {
          ...lineFields,
          expected: { value: '5', unit: 'KGM' },
          counted: { value: '2.5', unit: 'KGM' },
          variance: { value: '-2.5', unit: 'KGM' },
          reserved: { value: '0', unit: 'KGM' },
        },
      ],
    };
    expect(stockCountReviewSchema.safeParse(review).success).toBe(true);
  });

  it('CNT-T00 TC5 accepts a post result with no movement ids and with three', () => {
    const result = { commandId: id, stockCountId: id, state: 'posted' as const, version: 3 };
    expect(postStockCountResultSchema.safeParse({ ...result, movementIds: [] }).success).toBe(true);
    expect(
      postStockCountResultSchema.safeParse({ ...result, movementIds: [id, secondId, thirdId] })
        .success,
    ).toBe(true);
  });

  it('CNT-T00 TC6 accepts a sheet of 5,000 lines and refuses 5,001', () => {
    const lines = (count: number) => Array.from({ length: count }, () => sheetLine);
    expect(
      stockCountSheetSchema.safeParse(sheet(false, lines(stockCountLimits.linesCeiling))).success,
    ).toBe(true);
    expect(
      stockCountSheetSchema.safeParse(sheet(false, lines(stockCountLimits.linesCeiling + 1)))
        .success,
    ).toBe(false);
  });
});

describe('stock count size', () => {
  it('CNT-T00 TC6 still refuses a record command of 501 lines', () => {
    const lines = Array.from({ length: inventoryCommandLimits.linesMax + 1 }, () => ({
      countLineId: id,
      counted: kilograms,
    }));
    const result = recordCountedQuantitiesCommandSchema.safeParse({
      commandId: id,
      businessDate: '2026-12-14',
      stockCountId: id,
      lines,
    });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('lines');
  });

  it('CNT-T00 TC6 posts adjustments in batches of the command line limit', () => {
    expect(stockCountLimits.adjustmentLinesMax).toBe(inventoryCommandLimits.linesMax);
  });

  it('CNT-T00 TC6 names the scope refusals in the error list', () => {
    const codes = Object.values(stockCountErrors).map((error) => error.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'count_scope_overlap',
        'count_scope_too_large',
        'count_scope_changed',
        'count_place_not_countable',
      ]),
    );
  });
});
