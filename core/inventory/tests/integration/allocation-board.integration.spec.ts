import { eq } from 'drizzle-orm';
import type { AllocationBoardRow } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  raiseMaterialRequestCommand,
  readAllocationBoard,
  readAllocationBoardSummary,
  setInspectionRequiredCommand,
} from '../../index';
import { materialRequest, reservation } from '../../infra/material-request-schema';
import {
  branchId,
  clerk,
  ports,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReadPorts, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const BUSINESS_DATE = '2026-12-10';
const FIFTY_LINES = 50;
const ITEMS_IN_FIFTY_LINES = 10;
const OPEN_LINES = 10;
const NOISE_RESERVATIONS_PER_REQUEST = 1_000;
const readPorts = stockReadPorts();
const reader = () => stockReaderOf(database, clerk());

async function readAllRows(window: 'next_7_days' | 'next_14_days' | 'all') {
  const rows: AllocationBoardRow[] = [];
  let pageToken: string | undefined;
  do {
    const page = await readAllocationBoard(reader(), readPorts, {
      businessDate: BUSINESS_DATE,
      query: { window, pageSize: 100, pageToken },
    });
    rows.push(...page.rows);
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken !== undefined);
  return rows;
}

async function raise(input: {
  lines: { itemId: string; value: string }[];
  neededBy?: string;
  raisedOn?: string;
}) {
  const toLocationId = await seedLocation('production');
  const raised = await runCommand(raiseMaterialRequestCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: input.raisedOn ?? BUSINESS_DATE,
    neededBy: input.neededBy ?? '2026-12-12',
    toLocationId,
    lines: input.lines.map(({ itemId, value }) => ({
      itemId,
      variantId: null,
      quantity: { value, unit: 'KGM' },
    })),
  });
  return raised.data;
}

async function receive(itemId: string, locationType: string, value: string) {
  const posted = await receiveStockAt(itemId, await seedLocation(locationType), {
    value,
    unit: 'KGM',
  });
  return posted.data.lines[0]?.toStockKeyId ?? '';
}

function setInspection(itemId: string, inspectionRequired: boolean) {
  return runCommand(setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired,
  });
}

async function hold(lineId: string, stockKeyId: string, value: string) {
  const actor = clerk();
  await asUser(database, actor, (tx) =>
    tx.insert(reservation).values({
      tenantId: actor.tenantId,
      branchId: branchId(),
      createdBy: actor.id,
      updatedBy: actor.id,
      materialRequestLineId: lineId,
      stockKeyId,
      reservedBase: value,
      policyId: 'policy_a',
      policyVersion: 1,
      reservedByName: 'Sample Clerk',
    }),
  );
}

/** Many reservations on one line, in one statement. */
async function holdMany(lineId: string, stockKeyId: string, count: number) {
  const actor = clerk();
  await asUser(database, actor, (tx) =>
    tx.insert(reservation).values(
      Array.from({ length: count }, () => ({
        tenantId: actor.tenantId,
        branchId: branchId(),
        createdBy: actor.id,
        updatedBy: actor.id,
        materialRequestLineId: lineId,
        stockKeyId,
        reservedBase: '1',
        policyId: 'policy_a',
        policyVersion: 1,
        reservedByName: 'Sample Clerk',
      })),
    ),
  );
}

function setRequestState(requestId: string, change: { state: string; cancelReasonCode?: string }) {
  return asUser(database, clerk(), (tx) =>
    tx.update(materialRequest).set(change).where(eq(materialRequest.id, requestId)),
  );
}

function rowOf(rows: readonly AllocationBoardRow[], lineId: string) {
  return rows.find((row) => row.requestLineId === lineId);
}

describe('MRI-T11 allocation board', () => {
  beforeAll(seedMaterialRequestSeries);

  it('MRI-T11 TC2 returns lines needed within seven days and overdue lines, not later ones', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    // Raised before it fell due: a request is never raised with a needed-by date in the past.
    const overdue = await raise({
      lines: [{ itemId, value: '1' }],
      neededBy: '2026-12-05',
      raisedOn: '2026-12-01',
    });
    const lastDay = await raise({ lines: [{ itemId, value: '1' }], neededBy: '2026-12-16' });
    const dayAfter = await raise({ lines: [{ itemId, value: '1' }], neededBy: '2026-12-17' });

    const sevenDays = await readAllRows('next_7_days');
    const fourteenDays = await readAllRows('next_14_days');
    const everything = await readAllRows('all');

    expect(rowOf(sevenDays, overdue.lineIds[0] ?? '')).toBeDefined();
    expect(rowOf(sevenDays, lastDay.lineIds[0] ?? '')).toBeDefined();
    expect(rowOf(sevenDays, dayAfter.lineIds[0] ?? '')).toBeUndefined();
    expect(rowOf(fourteenDays, dayAfter.lineIds[0] ?? '')).toBeDefined();
    expect(rowOf(everything, dayAfter.lineIds[0] ?? '')).toBeDefined();
  });

  it('MRI-T11 TC2 leaves out a line needed after the fourteenth day', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const edge = await raise({ lines: [{ itemId, value: '1' }], neededBy: '2026-12-23' });
    const beyond = await raise({ lines: [{ itemId, value: '1' }], neededBy: '2026-12-24' });

    const fourteenDays = await readAllRows('next_14_days');
    const everything = await readAllRows('all');

    expect(rowOf(fourteenDays, edge.lineIds[0] ?? '')).toBeDefined();
    expect(rowOf(fourteenDays, beyond.lineIds[0] ?? '')).toBeUndefined();
    expect(rowOf(everything, beyond.lineIds[0] ?? '')).toBeDefined();
  });

  it('MRI-T11 TC3 counts in the summary what the rows show, for the date it was given', async () => {
    const allocatedItem = await seedItem({ unit: 'KGM' });
    const allocatedKey = await receive(allocatedItem, 'storage', '10');
    const allocated = await raise({ lines: [{ itemId: allocatedItem, value: '10' }] });
    await hold(allocated.lineIds[0] ?? '', allocatedKey, '10');
    const freeItem = await seedItem({ unit: 'KGM' });
    await receive(freeItem, 'storage', '10');
    const free = await raise({ lines: [{ itemId: freeItem, value: '6' }] });
    const waitingItem = await seedItem({ unit: 'KGM' });
    await receive(waitingItem, 'storage', '2');
    await setInspection(waitingItem, true);
    await receive(waitingItem, 'storage', '8');
    await setInspection(waitingItem, false);
    const waiting = await raise({ lines: [{ itemId: waitingItem, value: '9' }] });
    const shortItem = await seedItem({ unit: 'KGM' });
    await receive(shortItem, 'storage', '3');
    const short = await raise({ lines: [{ itemId: shortItem, value: '9' }] });

    const rows = await readAllRows('next_7_days');
    const summary = await readAllocationBoardSummary(reader(), {
      businessDate: BUSINESS_DATE,
      query: { window: 'next_7_days' },
    });

    expect(rowOf(rows, allocated.lineIds[0] ?? '')?.coverage).toBe('allocated');
    expect(rowOf(rows, free.lineIds[0] ?? '')).toMatchObject({
      coverage: 'can_allocate',
      availableToAllocate: { value: '6', unit: 'KGM' },
    });
    expect(rowOf(rows, waiting.lineIds[0] ?? '')).toMatchObject({
      coverage: 'waiting_on_inspection',
      availableToAllocate: { value: '2', unit: 'KGM' },
      waitingOnInspection: { value: '8', unit: 'KGM' },
      gap: { value: '0', unit: 'KGM' },
    });
    expect(rowOf(rows, short.lineIds[0] ?? '')).toMatchObject({
      coverage: 'short',
      availableToAllocate: { value: '3', unit: 'KGM' },
      gap: { value: '6', unit: 'KGM' },
    });
    const countOf = (...kinds: string[]) =>
      rows.filter((row) => kinds.includes(row.coverage)).length;
    expect(summary).toEqual({
      businessDate: BUSINESS_DATE,
      linesInWindow: rows.length,
      fullyCovered: countOf('allocated', 'can_allocate'),
      coveredAfterInspection: countOf('waiting_on_inspection'),
      short: countOf('short'),
    });
  });

  it('MRI-T11 TC3 counts stock waiting on a quality place as waiting, not free', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    await receive(itemId, 'quality', '5');
    await receive(itemId, 'receiving', '4');
    const { lineIds } = await raise({ lines: [{ itemId, value: '7' }] });

    const rows = await readAllRows('next_7_days');

    expect(rowOf(rows, lineIds[0] ?? '')).toMatchObject({
      coverage: 'waiting_on_inspection',
      availableToAllocate: { value: '0', unit: 'KGM' },
      waitingOnInspection: { value: '9', unit: 'KGM' },
    });
  });

  it('MRI-T11 TC4 leaves out lines of closed and cancelled requests', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const open = await raise({ lines: [{ itemId, value: '1' }] });
    const closed = await raise({ lines: [{ itemId, value: '1' }] });
    await setRequestState(closed.materialRequestId, { state: 'closed' });
    const cancelled = await raise({ lines: [{ itemId, value: '1' }] });
    await setRequestState(cancelled.materialRequestId, {
      state: 'cancelled',
      cancelReasonCode: 'no_longer_needed',
    });

    const rows = await readAllRows('all');

    expect(rowOf(rows, open.lineIds[0] ?? '')).toBeDefined();
    expect(rowOf(rows, closed.lineIds[0] ?? '')).toBeUndefined();
    expect(rowOf(rows, cancelled.lineIds[0] ?? '')).toBeUndefined();
  });

  it('MRI-T11 TC5 sends the same number of statements for a page of fifty lines as for two', async () => {
    const itemIds: string[] = [];
    for (let count = 0; count < ITEMS_IN_FIFTY_LINES; count += 1) {
      itemIds.push(await seedItem({ unit: 'KGM' }));
    }
    // A request lists each item once, so fifty lines take several requests.
    for (let request = 0; request < FIFTY_LINES / ITEMS_IN_FIFTY_LINES; request += 1) {
      await raise({ lines: itemIds.map((itemId) => ({ itemId, value: '1' })) });
    }
    const counting = countingReaderOf(database, clerk());
    try {
      const read = (pageSize: number) =>
        readAllocationBoard(counting.reader, readPorts, {
          businessDate: BUSINESS_DATE,
          query: { window: 'all', pageSize },
        });
      await read(2);
      const forTwo = counting.statements();
      const page = await read(FIFTY_LINES);
      expect(page.rows).toHaveLength(FIFTY_LINES);
      expect(counting.statements() - forTwo).toBe(forTwo);
    } finally {
      await counting.end();
    }
  });

  it('PERF-T08 TC3 gives the same rows and figures with thousands of reservations on closed and cancelled requests', async () => {
    const itemIds: string[] = [];
    for (let count = 0; count < OPEN_LINES; count += 1) {
      itemIds.push(await seedItem({ unit: 'KGM' }));
    }
    const stockKeyId = await receive(itemIds[0] ?? '', 'storage', '5');
    const open = await raise({ lines: itemIds.map((itemId) => ({ itemId, value: '2' })) });
    for (const lineId of open.lineIds) {
      await hold(lineId, stockKeyId, '1');
    }
    const summaryQuery = { businessDate: BUSINESS_DATE, query: { window: 'next_7_days' as const } };
    const ownRows = (rows: readonly AllocationBoardRow[]) =>
      rows.filter((row) => row.materialRequestId === open.materialRequestId);
    const rowsBefore = await readAllRows('next_7_days');
    const summaryBefore = await readAllocationBoardSummary(reader(), summaryQuery);

    const closed = await raise({ lines: [{ itemId: itemIds[0] ?? '', value: '1' }] });
    await holdMany(closed.lineIds[0] ?? '', stockKeyId, NOISE_RESERVATIONS_PER_REQUEST);
    await setRequestState(closed.materialRequestId, { state: 'closed' });
    const cancelled = await raise({ lines: [{ itemId: itemIds[0] ?? '', value: '1' }] });
    await holdMany(cancelled.lineIds[0] ?? '', stockKeyId, NOISE_RESERVATIONS_PER_REQUEST);
    await setRequestState(cancelled.materialRequestId, {
      state: 'cancelled',
      cancelReasonCode: 'no_longer_needed',
    });
    const rowsAfter = await readAllRows('next_7_days');
    const summaryAfter = await readAllocationBoardSummary(reader(), summaryQuery);

    expect(ownRows(rowsBefore)).toHaveLength(OPEN_LINES);
    expect(ownRows(rowsBefore).every((row) => row.allocated.value === '1')).toBe(true);
    expect(rowsAfter).toEqual(rowsBefore);
    expect(summaryAfter).toEqual(summaryBefore);
  });
});
