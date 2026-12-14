import { and, eq, inArray, sql } from 'drizzle-orm';
import { pgSchema, text, uuid, jsonb } from 'drizzle-orm/pg-core';
import { inventoryCommandErrors, stockCountErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  cancelStockCountCommand,
  finishCountingCommand,
  openStockCountCommand,
  receiveStockCommand,
  recordCountedQuantitiesCommand,
  transferCommand,
} from '../../index';
import { InventoryRefusal } from '../../application/line-support';
import type { InventoryPorts } from '../../application/ports';
import { internStockKey } from '../../infra/stock-key-repository';
import { balance } from '../../infra/schema';
import { stockCount } from '../../infra/stock-count-schema';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  placeCodeOf,
  readStoredCount,
  readStoredLines,
  readStoredPlaces,
  seedStockCountSeries,
} from './stock-count-fixture';
import { availableOwnKey, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const BUSINESS_DATE = '2026-12-14';
const COUNT_SAVE = new Set(['inventory.stock-count.save']);
const COUNT_EDIT = new Set(['inventory.stock-count.edit']);
const COUNT_CANCEL = new Set(['inventory.stock-count.cancel']);
const RECORD_LINES_MAX = 500;

const countAudit = pgSchema('audit').table('audit_entry', {
  fieldName: text('field_name').notNull(),
  entityId: uuid('entity_id').notNull(),
  entity: text('entity').notNull(),
  action: text('action').notNull(),
  beforeValue: jsonb('before_value').$type<unknown>(),
  afterValue: jsonb('after_value').$type<unknown>(),
});

let counting: CountingDatabase;

async function prepareCountDatabase(): Promise<void> {
  await database.reset();
  unitCodeOf.clear();
  await seedStockCountSeries(database);
}

beforeAll(async () => {
  counting = countingDatabase(database.appUrl, 2);
  await seedStockCountSeries(database);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(prepareCountDatabase);

function openCommand(factoryPorts: InventoryPorts = ports) {
  return openStockCountCommand({ branchId: branchId(), ports: factoryPorts });
}

function recordCommand() {
  return recordCountedQuantitiesCommand({ branchId: branchId(), ports });
}

function finishCommand() {
  return finishCountingCommand({ branchId: branchId() });
}

function cancelCommand() {
  return cancelStockCountCommand({ branchId: branchId() });
}

async function runOpen(body: unknown, granted: ReadonlySet<string> = COUNT_SAVE) {
  return executeCommand(await callerOf(clerk(), granted), openCommand(), body);
}

async function runRecord(
  body: unknown,
  options: { granted?: ReadonlySet<string>; db?: CountingDatabase['db'] } = {},
) {
  const caller = await callerOf(clerk(), options.granted ?? COUNT_EDIT);
  return executeCommand(
    options.db === undefined ? caller : { ...caller, db: options.db },
    recordCommand(),
    body,
  );
}

async function runFinish(
  body: unknown,
  options: { granted?: ReadonlySet<string>; db?: CountingDatabase['db'] } = {},
) {
  const caller = await callerOf(clerk(), options.granted ?? COUNT_EDIT);
  return executeCommand(
    options.db === undefined ? caller : { ...caller, db: options.db },
    finishCommand(),
    body,
  );
}

async function runCancel(body: unknown, granted: ReadonlySet<string> = COUNT_CANCEL) {
  return executeCommand(await callerOf(clerk(), granted), cancelCommand(), body);
}

function openBody(locationIds: readonly string[], overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    locationIds: [...locationIds],
    itemIds: [],
    blind: false,
    ...overrides,
  };
}

function recordBody(
  stockCountId: string,
  lines: readonly { countLineId: string; counted: { value: string; unit: string } }[],
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    stockCountId,
    lines: [...lines],
    ...overrides,
  };
}

function finishBody(
  stockCountId: string,
  expectedVersion: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    stockCountId,
    expectedVersion,
    ...overrides,
  };
}

function cancelBody(
  stockCountId: string,
  expectedVersion: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    stockCountId,
    expectedVersion,
    reasonCode: 'entered_in_error',
    ...overrides,
  };
}

async function receiveAt(input: {
  itemId: string;
  locationId: string;
  value: string;
  unit: string;
}) {
  const received = await receiveStockAt(
    input.itemId,
    input.locationId,
    qty(input.value, input.unit),
  );
  return received.data.lines[0]?.toStockKeyId ?? '';
}

async function storedCount(id: string) {
  return readStoredCount(database, id);
}

async function storedLines(stockCountId: string) {
  return readStoredLines(database, stockCountId);
}

async function storedPlaces(stockCountId: string) {
  return readStoredPlaces(database, stockCountId);
}

async function auditOfLines(lineIds: readonly string[]) {
  if (lineIds.length === 0) {
    return [];
  }
  return asUser(database, clerk(), (tx) =>
    tx
      .select({
        fieldName: countAudit.fieldName,
        entityId: countAudit.entityId,
        // As text: Drizzle's jsonb column parses the driver's string again, so '3.000000' would read as 3.
        beforeValue: sql<string | null>`${countAudit.beforeValue} #>> '{}'`,
        afterValue: sql<string | null>`${countAudit.afterValue} #>> '{}'`,
      })
      .from(countAudit)
      .where(
        and(eq(countAudit.entity, 'stock_count_line'), inArray(countAudit.entityId, [...lineIds])),
      ),
  );
}

async function auditOfCount(stockCountId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: countAudit.fieldName, action: countAudit.action })
      .from(countAudit)
      .where(and(eq(countAudit.entity, 'stock_count'), eq(countAudit.entityId, stockCountId))),
  );
}

async function expectRefusal(
  attempt: Promise<unknown>,
  refusal: { code: string; detailParts?: readonly string[] },
): Promise<void> {
  try {
    await attempt;
    expect.fail(`expected ${refusal.code}`);
  } catch (error) {
    if (!(error instanceof InventoryRefusal)) {
      throw error;
    }
    expect(error.refusalCode).toBe(refusal.code);
    const detail = error.fields?.[0]?.message ?? '';
    for (const part of refusal.detailParts ?? []) {
      expect(detail).toContain(part);
    }
  }
}

async function openCountingPlace(input: {
  unit: string;
  quantities: readonly string[];
  itemIds?: readonly string[];
}) {
  const placeId = await seedLocation('storage');
  const itemIds: string[] = [];
  const keyIds: string[] = [];
  for (const quantity of input.quantities) {
    const itemId = await seedItem({ unit: input.unit, decimals: input.unit === 'KGM' ? 6 : 3 });
    itemIds.push(itemId);
    keyIds.push(
      await receiveAt({ itemId, locationId: placeId, value: quantity, unit: input.unit }),
    );
  }
  const opened = await runOpen(openBody([placeId], { itemIds: input.itemIds ?? [] }));
  if (!opened.data.stockCountId) {
    throw new Error('Opening the stock count did not return an id.');
  }
  const lines = await storedLines(opened.data.stockCountId);
  return { placeId, itemIds, keyIds, opened, lines };
}

async function recordAllLines(
  stockCountId: string,
  lines: readonly { id: string }[],
  counted: { value: string; unit: string },
) {
  for (let start = 0; start < lines.length; start += RECORD_LINES_MAX) {
    const chunk = lines.slice(start, start + RECORD_LINES_MAX);
    await runRecord(
      recordBody(
        stockCountId,
        chunk.map((line) => ({ countLineId: line.id, counted })),
      ),
    );
  }
}

async function insertAppearedStock(itemId: string, locationId: string, qtyBase: string) {
  const user = clerk();
  return asUser(database, user, async (tx) => {
    const interned = await internStockKey(
      tx,
      writeStamp(user),
      availableOwnKey({ branchId: branchId(), itemId, locationId }),
    );
    await tx.insert(balance).values({
      tenantId: user.tenantId,
      branchId: branchId(),
      stockKeyId: interned.id,
      qtyBase,
      createdBy: user.id,
      updatedBy: user.id,
    });
    return interned.id;
  });
}

async function markPosted(stockCountId: string) {
  const postedAt = new Date('2026-12-14T10:00:00Z');
  await asUser(database, clerk(), (tx) =>
    tx
      .update(stockCount)
      .set({
        state: 'posted',
        finishedAt: postedAt,
        finishedByName: 'Sample Counter',
        postedOn: BUSINESS_DATE,
        postedAt,
        postedByName: 'Sample Approver',
      })
      .where(eq(stockCount.id, stockCountId)),
  );
}

async function receiveMany(placeId: string, keyCount: number): Promise<void> {
  const itemIds: string[] = [];
  for (let made = 0; made < keyCount; made += 1) {
    itemIds.push(await seedItem({ unit: 'NAR' }));
  }
  for (let start = 0; start < itemIds.length; start += RECORD_LINES_MAX) {
    const chunk = itemIds.slice(start, start + RECORD_LINES_MAX);
    await runCommand(receiveStockCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-01',
      sourceDocument: null,
      lines: chunk.map((itemId) => ({
        itemId,
        variantId: null,
        quantity: qty('1', 'NAR'),
        toLocationId: placeId,
      })),
    });
  }
}

async function statementsOfFinish(keyCount: number): Promise<number> {
  const placeId = await seedLocation('storage');
  if (keyCount <= 2) {
    for (let made = 0; made < keyCount; made += 1) {
      const itemId = await seedItem({ unit: 'NAR' });
      await receiveAt({ itemId, locationId: placeId, value: '1', unit: 'NAR' });
    }
  } else {
    await receiveMany(placeId, keyCount);
  }
  const opened = await runOpen(openBody([placeId]));
  const lines = await storedLines(opened.data.stockCountId);
  await recordAllLines(opened.data.stockCountId, lines, qty('1', 'NAR'));
  const stored = await storedCount(opened.data.stockCountId);
  if (!stored) {
    throw new Error(`The stock count ${opened.data.stockCountId} was not stored.`);
  }
  const caller = { ...(await callerOf(clerk(), COUNT_EDIT)), db: counting.db };
  counting.reset();
  await executeCommand(
    caller,
    finishCommand(),
    finishBody(opened.data.stockCountId, stored.version),
  );
  return counting.statements();
}

describe('CNT-T04 record, finish and cancel a stock count', () => {
  it('CNT-T04 TC1 records two lines in the base unit and a related unit, raises the version and audits each line', async () => {
    const placeId = await seedLocation('storage');
    const pieceItem = await seedItem({ unit: 'NAR' });
    const massItem = await seedItem({ unit: 'KGM', decimals: 6 });
    const pieceKey = await receiveAt({
      itemId: pieceItem,
      locationId: placeId,
      value: '4',
      unit: 'NAR',
    });
    const massKey = await receiveAt({
      itemId: massItem,
      locationId: placeId,
      value: '2',
      unit: 'KGM',
    });
    const opened = await runOpen(openBody([placeId]));
    const lines = await storedLines(opened.data.stockCountId);
    const pieceLine = lines.find((line) => line.stockKeyId === pieceKey);
    const massLine = lines.find((line) => line.stockKeyId === massKey);
    if (!pieceLine || !massLine) {
      throw new Error('The opened count is missing a snapshot line.');
    }
    const before = await storedCount(opened.data.stockCountId);
    const recorded = await runRecord(
      recordBody(opened.data.stockCountId, [
        { countLineId: pieceLine.id, counted: qty('3', 'NAR') },
        { countLineId: massLine.id, counted: qty('1500', 'GRM') },
      ]),
    );
    expect(recorded.data.lineCount).toBe(2);
    expect(recorded.data.version).toBe((before?.version ?? 0) + 1);
    const stored = await storedLines(opened.data.stockCountId);
    const storedPiece = stored.find((line) => line.id === pieceLine.id);
    const storedMass = stored.find((line) => line.id === massLine.id);
    expect(storedPiece).toMatchObject({
      countedValue: '3.000000',
      countedUnit: 'NAR',
      countedBase: '3.000000',
      countedById: clerk().id,
      countedByName: clerk().email,
    });
    expect(storedPiece?.countedAt).toBeInstanceOf(Date);
    expect(storedMass).toMatchObject({
      countedValue: '1500.000000',
      countedUnit: 'GRM',
      countedBase: '1.500000',
      countedById: clerk().id,
      countedByName: clerk().email,
    });
    expect(storedMass?.countedAt).toBeInstanceOf(Date);
    expect((await storedCount(opened.data.stockCountId))?.version).toBe(recorded.data.version);
    const audits = await auditOfLines([pieceLine.id, massLine.id]);
    const countedBaseRows = audits.filter((row) => row.fieldName === 'counted_base');
    expect(countedBaseRows).toHaveLength(2);
    expect(audits.some((row) => row.fieldName === 'write_outcome')).toBe(true);
  });

  it('CNT-T04 TC2 records a line again, replacing the value and auditing the old counted base', async () => {
    const arranged = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    const line = arranged.lines[0];
    if (!line) {
      throw new Error('The opened count has no line.');
    }
    await runRecord(
      recordBody(arranged.opened.data.stockCountId, [
        { countLineId: line.id, counted: qty('3', 'NAR') },
      ]),
    );
    await runRecord(
      recordBody(arranged.opened.data.stockCountId, [
        { countLineId: line.id, counted: qty('2', 'NAR') },
      ]),
    );
    const [stored] = await storedLines(arranged.opened.data.stockCountId);
    expect(stored?.countedValue).toBe('2.000000');
    expect(stored?.countedBase).toBe('2.000000');
    const audits = await auditOfLines([line.id]);
    const countedBaseRows = audits.filter((row) => row.fieldName === 'counted_base');
    expect(countedBaseRows.map((row) => row.beforeValue)).toContain('3.000000');
    expect(audits.some((row) => row.fieldName === 'write_outcome')).toBe(true);
  });

  it('CNT-T04 TC3 stores a counted zero as a count', async () => {
    const arranged = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    const line = arranged.lines[0];
    if (!line) {
      throw new Error('The opened count has no line.');
    }
    await runRecord(
      recordBody(arranged.opened.data.stockCountId, [
        { countLineId: line.id, counted: qty('0', 'NAR') },
      ]),
    );
    const [stored] = await storedLines(arranged.opened.data.stockCountId);
    expect(stored?.countedValue).toBe('0.000000');
    expect(stored?.countedBase).toBe('0.000000');
    expect(stored?.countedById).toBe(clerk().id);
  });

  it('CNT-T04 TC4 refuses a line of another count, a count that is not counting, and a unit with no conversion', async () => {
    const first = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    const second = await openCountingPlace({ unit: 'NAR', quantities: ['2'] });
    const otherLine = second.lines[0];
    const firstLine = first.lines[0];
    if (!otherLine || !firstLine) {
      throw new Error('The opened counts need a line each.');
    }
    await expectRefusal(
      runRecord(
        recordBody(first.opened.data.stockCountId, [
          { countLineId: otherLine.id, counted: qty('1', 'NAR') },
        ]),
      ),
      { code: stockCountErrors.lineNotOnCount.code, detailParts: [otherLine.id] },
    );

    const reviewCount = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    const reviewLine = reviewCount.lines[0];
    if (!reviewLine) {
      throw new Error('The review count has no line.');
    }
    await runRecord(
      recordBody(reviewCount.opened.data.stockCountId, [
        { countLineId: reviewLine.id, counted: qty('4', 'NAR') },
      ]),
    );
    const reviewStored = await storedCount(reviewCount.opened.data.stockCountId);
    await runFinish(finishBody(reviewCount.opened.data.stockCountId, reviewStored?.version ?? 0));

    const postedCount = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    await markPosted(postedCount.opened.data.stockCountId);

    const cancelledCount = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    const cancelledStored = await storedCount(cancelledCount.opened.data.stockCountId);
    await runCancel(
      cancelBody(cancelledCount.opened.data.stockCountId, cancelledStored?.version ?? 0),
    );

    const cases = [
      {
        stockCountId: reviewCount.opened.data.stockCountId,
        lineId: reviewLine.id,
        state: 'review',
      },
      {
        stockCountId: postedCount.opened.data.stockCountId,
        lineId: postedCount.lines[0]?.id ?? '',
        state: 'posted',
      },
      {
        stockCountId: cancelledCount.opened.data.stockCountId,
        lineId: cancelledCount.lines[0]?.id ?? '',
        state: 'cancelled',
      },
    ];
    for (const row of cases) {
      await expectRefusal(
        runRecord(
          recordBody(row.stockCountId, [{ countLineId: row.lineId, counted: qty('1', 'NAR') }]),
        ),
        { code: stockCountErrors.stateNotAllowed.code, detailParts: [row.state] },
      );
    }

    await expectRefusal(
      runRecord(
        recordBody(first.opened.data.stockCountId, [
          { countLineId: firstLine.id, counted: qty('1', 'LTR') },
        ]),
      ),
      { code: inventoryCommandErrors.unitNotConvertible.code },
    );
  });

  it('CNT-T04 TC5 finishes a fully counted count into review with finished_at set', async () => {
    const arranged = await openCountingPlace({ unit: 'NAR', quantities: ['4', '2'] });
    await recordAllLines(arranged.opened.data.stockCountId, arranged.lines, qty('1', 'NAR'));
    const before = await storedCount(arranged.opened.data.stockCountId);
    const finished = await runFinish(
      finishBody(arranged.opened.data.stockCountId, before?.version ?? 0),
    );
    expect(finished.data.state).toBe('review');
    const stored = await storedCount(arranged.opened.data.stockCountId);
    expect(stored?.state).toBe('review');
    expect(stored?.finishedAt).toBeInstanceOf(Date);
    expect(stored?.finishedByName).toBe(clerk().email);
    const audits = await auditOfCount(arranged.opened.data.stockCountId);
    expect(audits.some((row) => row.fieldName === 'write_outcome')).toBe(true);
  });

  it('CNT-T04 TC6 refuses finish with two uncounted lines, and refuses a stale version', async () => {
    const arranged = await openCountingPlace({ unit: 'NAR', quantities: ['4', '2', '3'] });
    const first = arranged.lines[0];
    if (!first) {
      throw new Error('The opened count has no line.');
    }
    await runRecord(
      recordBody(arranged.opened.data.stockCountId, [
        { countLineId: first.id, counted: qty('4', 'NAR') },
      ]),
    );
    const afterRecord = await storedCount(arranged.opened.data.stockCountId);
    const uncounted = arranged.lines.filter((line) => line.id !== first.id);
    await expectRefusal(
      runFinish(finishBody(arranged.opened.data.stockCountId, afterRecord?.version ?? 0)),
      {
        code: stockCountErrors.linesUncounted.code,
        detailParts: ['2', ...uncounted.map((line) => String(line.lineNo))],
      },
    );
    await expect(runFinish(finishBody(arranged.opened.data.stockCountId, 1))).rejects.toMatchObject(
      { code: 'WRITE-003' },
    );
  });

  it('CNT-T04 TC7 cancels a counting count and a review count, releases the freeze, and lets a transfer post', async () => {
    for (const stage of ['counting', 'review'] as const) {
      const placeId = await seedLocation('storage');
      const destinationId = await seedLocation('storage');
      const itemId = await seedItem({ unit: 'NAR' });
      const keyId = await receiveAt({ itemId, locationId: placeId, value: '4', unit: 'NAR' });
      const opened = await runOpen(openBody([placeId]));
      const lines = await storedLines(opened.data.stockCountId);
      if (stage === 'review') {
        await recordAllLines(opened.data.stockCountId, lines, qty('4', 'NAR'));
        const counted = await storedCount(opened.data.stockCountId);
        await runFinish(finishBody(opened.data.stockCountId, counted?.version ?? 0));
      }
      const before = await storedCount(opened.data.stockCountId);
      const cancelled = await runCancel(
        cancelBody(opened.data.stockCountId, before?.version ?? 0, {
          reasonCode: 'recount_needed',
        }),
      );
      expect(cancelled.data.state).toBe('cancelled');
      expect((await storedCount(opened.data.stockCountId))?.state).toBe('cancelled');
      expect((await storedCount(opened.data.stockCountId))?.cancelReasonCode).toBe(
        'recount_needed',
      );
      const places = await storedPlaces(opened.data.stockCountId);
      expect(places.every((place) => place.freezing === false)).toBe(true);
      const transferred = await runCommand(transferCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        lines: [{ stockKeyId: keyId, quantity: qty('1', 'NAR'), toLocationId: destinationId }],
      });
      expect(transferred.data.movementId).toBeTruthy();
      expect(await balanceOf(keyId)).toBe('3.000000');
    }
  });

  it('CNT-T04 TC8 refuses cancelling a posted count', async () => {
    const arranged = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    await markPosted(arranged.opened.data.stockCountId);
    const stored = await storedCount(arranged.opened.data.stockCountId);
    await expectRefusal(
      runCancel(cancelBody(arranged.opened.data.stockCountId, stored?.version ?? 0)),
      { code: stockCountErrors.stateNotAllowed.code, detailParts: ['posted'] },
    );
  });

  it('CNT-T04 TC9 returns the stored result for the same command id, refuses another body, and checks permissions', async () => {
    const arranged = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    const line = arranged.lines[0];
    if (!line) {
      throw new Error('The opened count has no line.');
    }
    const record = recordBody(arranged.opened.data.stockCountId, [
      { countLineId: line.id, counted: qty('3', 'NAR') },
    ]);
    const firstRecord = await runRecord(record);
    const replayRecord = await runRecord(record);
    expect(replayRecord.data).toEqual(firstRecord.data);
    await expect(
      runRecord({
        ...record,
        lines: [{ countLineId: line.id, counted: qty('2', 'NAR') }],
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });

    const afterRecord = await storedCount(arranged.opened.data.stockCountId);
    const finish = finishBody(arranged.opened.data.stockCountId, afterRecord?.version ?? 0);
    const firstFinish = await runFinish(finish);
    const replayFinish = await runFinish(finish);
    expect(replayFinish.data).toEqual(firstFinish.data);
    await expect(runFinish({ ...finish, expectedVersion: 1 })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });

    const reviewCount = await openCountingPlace({ unit: 'NAR', quantities: ['2'] });
    const reviewStored = await storedCount(reviewCount.opened.data.stockCountId);
    const cancel = cancelBody(reviewCount.opened.data.stockCountId, reviewStored?.version ?? 0);
    const firstCancel = await runCancel(cancel);
    const replayCancel = await runCancel(cancel);
    expect(replayCancel.data).toEqual(firstCancel.data);
    await expect(runCancel({ ...cancel, reasonCode: 'scope_wrong' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });

    const permissionCount = await openCountingPlace({ unit: 'NAR', quantities: ['5'] });
    const permissionLine = permissionCount.lines[0];
    if (!permissionLine) {
      throw new Error('The permission count has no line.');
    }
    await expect(
      runRecord(
        recordBody(permissionCount.opened.data.stockCountId, [
          { countLineId: permissionLine.id, counted: qty('5', 'NAR') },
        ]),
        { granted: new Set() },
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      runFinish(finishBody(permissionCount.opened.data.stockCountId, 1), {
        granted: new Set(),
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      runCancel(cancelBody(permissionCount.opened.data.stockCountId, 1), new Set()),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      runRecord(
        recordBody(permissionCount.opened.data.stockCountId, [
          { countLineId: permissionLine.id, counted: qty('5', 'NAR') },
        ]),
        { granted: COUNT_SAVE },
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });

  it('CNT-T04 TC12 refuses finish when stock appears on the scope, and allows a zero key or an item outside the list', async () => {
    const appeared = await openCountingPlace({ unit: 'NAR', quantities: ['4'] });
    await recordAllLines(appeared.opened.data.stockCountId, appeared.lines, qty('4', 'NAR'));
    const extraItem = await seedItem({ unit: 'NAR' });
    const appearedKey = await insertAppearedStock(extraItem, appeared.placeId, '2');
    const appearedPlace = await placeCodeOf(database, appeared.placeId);
    const appearedStored = await storedCount(appeared.opened.data.stockCountId);
    await expectRefusal(
      runFinish(finishBody(appeared.opened.data.stockCountId, appearedStored?.version ?? 0)),
      { code: stockCountErrors.scopeChanged.code, detailParts: [appearedKey, appearedPlace] },
    );
    expect((await storedCount(appeared.opened.data.stockCountId))?.state).toBe('counting');

    const zeroPlace = await seedLocation('storage');
    const zeroItem = await seedItem({ unit: 'NAR' });
    await receiveAt({ itemId: zeroItem, locationId: zeroPlace, value: '4', unit: 'NAR' });
    const zeroOpened = await runOpen(openBody([zeroPlace]));
    const zeroLines = await storedLines(zeroOpened.data.stockCountId);
    await recordAllLines(zeroOpened.data.stockCountId, zeroLines, qty('4', 'NAR'));
    const zeroExtra = await seedItem({ unit: 'NAR' });
    await insertAppearedStock(zeroExtra, zeroPlace, '0');
    const zeroStored = await storedCount(zeroOpened.data.stockCountId);
    const zeroFinished = await runFinish(
      finishBody(zeroOpened.data.stockCountId, zeroStored?.version ?? 0),
    );
    expect(zeroFinished.data.state).toBe('review');

    const listedPlace = await seedLocation('storage');
    const listedItem = await seedItem({ unit: 'NAR' });
    await receiveAt({ itemId: listedItem, locationId: listedPlace, value: '4', unit: 'NAR' });
    const listedOpened = await runOpen(openBody([listedPlace], { itemIds: [listedItem] }));
    const listedLines = await storedLines(listedOpened.data.stockCountId);
    await recordAllLines(listedOpened.data.stockCountId, listedLines, qty('4', 'NAR'));
    const outsideItem = await seedItem({ unit: 'NAR' });
    await insertAppearedStock(outsideItem, listedPlace, '3');
    const listedStored = await storedCount(listedOpened.data.stockCountId);
    const listedFinished = await runFinish(
      finishBody(listedOpened.data.stockCountId, listedStored?.version ?? 0),
    );
    expect(listedFinished.data.state).toBe('review');
  });

  it('CNT-T04 TC13 finishes 600 lines with one scope check and one uncounted check, independent of line count', async () => {
    const twoLines = await statementsOfFinish(2);
    await database.reset();
    unitCodeOf.clear();
    await seedStockCountSeries(database);
    const sixHundred = await statementsOfFinish(600);
    expect(sixHundred).toBe(twoLines);
  });
});
