import * as contractsIndex from '../src/index';
import {
  allocationBoardPageSchema,
  allocationBoardPaths,
  allocationBoardQuerySchema,
  allocationBoardRowSchema,
  allocationBoardSummaryQuerySchema,
  allocationBoardSummarySchema,
  allocationBoardWindows,
  coverageKinds,
} from '../src/inventory-allocation-board';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const kilograms = { value: '10', unit: 'KGM' };

const row = {
  requestLineId: id,
  materialRequestId: secondId,
  number: 'MR-1',
  forDocument: { type: 'order', code: 'ORD-1' },
  neededBy: '2026-12-15',
  item: { id, code: 'item_a', name: 'Item A' },
  need: kilograms,
  allocated: { value: '4', unit: 'KGM' },
  availableToAllocate: { value: '3', unit: 'KGM' },
  waitingOnInspection: { value: '1', unit: 'KGM' },
  gap: { value: '2', unit: 'KGM' },
  coverage: 'short' as const,
};

const summary = {
  businessDate: '2026-12-11',
  linesInWindow: 12,
  fullyCovered: 5,
  coveredAfterInspection: 3,
  short: 4,
};

describe('allocation board contract', () => {
  it('MRI-T00c TC1 parses a sample row and summary', () => {
    expect(allocationBoardRowSchema.parse(row).coverage).toBe('short');
    expect(allocationBoardRowSchema.parse({ ...row, forDocument: null }).forDocument).toBeNull();
    expect(allocationBoardSummarySchema.parse(summary).linesInWindow).toBe(12);
    expect(allocationBoardPageSchema.parse({ rows: [row], nextPageToken: null }).rows).toHaveLength(
      1,
    );
    expect(allocationBoardQuerySchema.parse({}).window).toBe('next_7_days');
    expect(allocationBoardQuerySchema.parse({}).pageSize).toBe(50);
    expect(allocationBoardWindows).toEqual(['next_7_days', 'next_14_days', 'all']);
    expect(coverageKinds).toEqual(['allocated', 'can_allocate', 'waiting_on_inspection', 'short']);
    for (const coverage of coverageKinds) {
      expect(allocationBoardRowSchema.safeParse({ ...row, coverage }).success).toBe(true);
    }
    for (const window of allocationBoardWindows) {
      expect(allocationBoardQuerySchema.safeParse({ window }).success).toBe(true);
    }
    expect(allocationBoardPaths.board).toBe('/v1/inventory/allocation-board');
    expect(allocationBoardPaths.summary).toBe('/v1/inventory/allocation-board/summary');
    expect(contractsIndex.allocationBoardRowSchema).toBe(allocationBoardRowSchema);
    expect(contractsIndex.allocationBoardSummarySchema).toBe(allocationBoardSummarySchema);
  });

  it('MRI-T00c TC2 refuses an unknown window or coverage kind, or a negative count', () => {
    expect(allocationBoardQuerySchema.safeParse({ window: 'tomorrow' }).success).toBe(false);
    expect(allocationBoardRowSchema.safeParse({ ...row, coverage: 'partial' }).success).toBe(false);
    for (const field of [
      'linesInWindow',
      'fullyCovered',
      'coveredAfterInspection',
      'short',
    ] as const) {
      for (const bad of [-1, 1.5, '3']) {
        expect(allocationBoardSummarySchema.safeParse({ ...summary, [field]: bad }).success).toBe(
          false,
        );
      }
    }
    expect(
      allocationBoardSummarySchema.safeParse({
        ...summary,
        businessDate: '2026-12-11T00:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      allocationBoardRowSchema.safeParse({
        ...row,
        need: { value: 10, unit: 'KGM' },
      }).success,
    ).toBe(false);
  });

  it('MRI-T00d TC1 parses the summary window and defaults it to the next 7 days', () => {
    expect(allocationBoardSummaryQuerySchema.parse({ window: 'next_14_days' }).window).toBe(
      'next_14_days',
    );
    expect(allocationBoardSummaryQuerySchema.parse({}).window).toBe('next_7_days');
    expect(allocationBoardSummaryQuerySchema.safeParse({ window: 'next_30_days' }).success).toBe(
      false,
    );
  });
});
