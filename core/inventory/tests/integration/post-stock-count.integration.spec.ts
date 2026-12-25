import { and, eq, inArray } from 'drizzle-orm';
import { stockCountErrors, stockCountLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import {
  finishCountingCommand,
  openStockCountCommand,
  postStockCountCommand,
  receiveStockCommand,
  recordCountedQuantitiesCommand,
  transferCommand,
} from '../../index';
import { InventoryRefusal } from '../../application/line-support';
import { balance, movement, movementLine } from '../../infra/schema';
import { stockCount } from '../../infra/stock-count-schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { YESTERDAY, portsToday, receiveLot } from './expired-stock-fixtures';
import { readStoredLines, readStoredPlaces, seedStockCountSeries } from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'NAR';
const BUSINESS_DATE = '2026-12-14';
const POST_DATE = '2026-12-15';
const COUNT_SAVE = new Set(['inventory.stock-count.save']);
const COUNT_EDIT = new Set(['inventory.stock-count.edit']);
const COUNT_APPROVE = new Set(['inventory.stock-count.approve']);
const RECORD_LINES_MAX = 500;
const LARGE_TEST_TIMEOUT_MS = 180_000;
const VARIANCE_LINE_COUNT_TC9 = 1200;
const MATCHING_LINE_COUNT_TC9 = 3800;
const FIRST_BATCH_NUMBER = 1;

beforeAll(async () => {
  await seedStockCountSeries(database);
});

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
  await seedStockCountSeries(database);
});

function approver() {
  return tenantBranchUser(homeTenant(database), 0);
}

function openCommand() {
  return openStockCountCommand({ branchId: branchId(), ports });
}

function recordCommand() {
  return recordCountedQuantitiesCommand({ branchId: branchId(), ports });
}

function finishCommand() {
  return finishCountingCommand({ branchId: branchId() });
}

function postCommand() {
  return postStockCountCommand({ branchId: branchId(), ports });
}

async function runOpen(body: unknown) {
  return executeCommand(await callerOf(clerk(), COUNT_SAVE), openCommand(), body);
}

async function runRecord(body: unknown) {
  return executeCommand(await callerOf(clerk(), COUNT_EDIT), recordCommand(), body);
}

async function runFinish(body: unknown) {
  return executeCommand(await callerOf(clerk(), COUNT_EDIT), finishCommand(), body);
}

async function runPost(
  body: unknown,
  options: {
    granted?: ReadonlySet<string>;
    user?: ReturnType<typeof clerk>;
  } = {},
) {
  return executeCommand(
    await callerOf(options.user ?? approver(), options.granted ?? COUNT_APPROVE),
    postCommand(),
    body,
  );
}

function openCountBody(locationIds: readonly string[]) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    locationIds: locationIds.slice(),
    itemIds: [] as string[],
    blind: false,
  };
}

function recordCountBody(
  stockCountId: string,
  lines: readonly { countLineId: string; counted: { value: string; unit: string } }[],
) {
  return {
    stockCountId,
    lines: lines.slice(),
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
  };
}

function finishBody(stockCountId: string, expectedVersion: number) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    stockCountId,
    expectedVersion,
  };
}

function postBody(
  stockCountId: string,
  expectedVersion: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: POST_DATE,
    stockCountId,
    expectedVersion,
    ...overrides,
  };
}

async function receiveKeyAt(itemId: string, locationId: string, value: string): Promise<string> {
  const posted = await receiveStockAt(itemId, locationId, qty(value, UNIT));
  const firstLine = posted.data.lines.at(0);
  return firstLine?.toStockKeyId ?? '';
}

async function loadCount(stockCountId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(stockCount).where(eq(stockCount.id, stockCountId)).limit(1),
  );
  return rows.at(0);
}

async function storedLines(stockCountId: string) {
  return readStoredLines(database, stockCountId);
}

async function storedPlaces(stockCountId: string) {
  return readStoredPlaces(database, stockCountId);
}

async function adjustmentMovements() {
  return asUser(database, clerk(), (tx) =>
    tx.select().from(movement).where(eq(movement.movementType, 'adjustment')),
  );
}

async function linesOfMovements(movementIds: readonly string[]) {
  if (movementIds.length === 0) {
    return [];
  }
  return asUser(database, clerk(), (tx) =>
    tx
      .select()
      .from(movementLine)
      .where(inArray(movementLine.movementId, [...movementIds])),
  );
}

async function auditOf(entity: string, entityId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntryProbe.fieldName, action: auditEntryProbe.action })
      .from(auditEntryProbe)
      .where(and(eq(auditEntryProbe.entity, entity), eq(auditEntryProbe.entityId, entityId))),
  );
}

async function expectCountRefusal(
  attempt: Promise<unknown>,
  code: string,
  detailParts: readonly string[] = [],
): Promise<void> {
  const outcome = await attempt.then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (outcome.ok) {
    expect.fail(`expected ${code}`);
  }
  if (!(outcome.error instanceof InventoryRefusal)) {
    throw outcome.error;
  }
  expect(outcome.error.refusalCode).toBe(code);
  const detail = outcome.error.fields?.[0]?.message ?? '';
  for (const part of detailParts) {
    expect(detail).toContain(part);
  }
}

async function recordCountedByKey(stockCountId: string, countedByKey: ReadonlyMap<string, string>) {
  const lines = await storedLines(stockCountId);
  for (let start = 0; start < lines.length; start += RECORD_LINES_MAX) {
    const chunk = lines.slice(start, start + RECORD_LINES_MAX);
    await runRecord(
      recordCountBody(
        stockCountId,
        chunk.map((line) => ({
          countLineId: line.id,
          counted: qty(countedByKey.get(line.stockKeyId) ?? '0', UNIT),
        })),
      ),
    );
  }
}

async function finishCount(stockCountId: string) {
  const stored = await loadCount(stockCountId);
  if (!stored) {
    throw new Error(`The stock count ${stockCountId} was not stored.`);
  }
  await runFinish(finishBody(stockCountId, stored.version));
  const reviewed = await loadCount(stockCountId);
  if (!reviewed) {
    throw new Error(`The stock count ${stockCountId} was not stored after finish.`);
  }
  return reviewed;
}

async function openReviewedPlace(quantities: readonly string[]) {
  const placeId = await seedLocation('storage');
  const keyIds: string[] = [];
  for (const quantity of quantities) {
    const itemId = await seedItem({ unit: UNIT });
    keyIds.push(await receiveKeyAt(itemId, placeId, quantity));
  }
  const opened = await runOpen(openCountBody([placeId]));
  return { placeId, keyIds, stockCountId: opened.data.stockCountId };
}

async function seedManyKeys(placeId: string, keyCount: number, value: string): Promise<string[]> {
  const itemIds: string[] = [];
  for (let made = 0; made < keyCount; made += 1) {
    itemIds.push(await seedItem({ unit: UNIT }));
  }
  const keyIds: string[] = [];
  for (let start = 0; start < itemIds.length; start += RECORD_LINES_MAX) {
    const chunk = itemIds.slice(start, start + RECORD_LINES_MAX);
    const received = await runCommand(receiveStockCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-01',
      sourceDocument: null,
      lines: chunk.map((itemId) => ({
        itemId,
        variantId: null,
        quantity: qty(value, UNIT),
        toLocationId: placeId,
      })),
    });
    for (const line of received.data.lines) {
      keyIds.push(line.toStockKeyId ?? '');
    }
  }
  return keyIds;
}

async function setReserved(stockKeyId: string, reservedBase: string) {
  await asUser(database, clerk(), (tx) =>
    tx.update(balance).set({ reservedBase }).where(eq(balance.stockKeyId, stockKeyId)),
  );
}

async function raiseOnHand(stockKeyId: string, qtyBase: string) {
  await asUser(database, clerk(), (tx) =>
    tx.update(balance).set({ qtyBase }).where(eq(balance.stockKeyId, stockKeyId)),
  );
}

async function openReviewedMany(input: {
  keyCount: number;
  varianceCount: number;
  received: string;
  matchingCounted: string;
  varianceCounted: string;
}) {
  const placeId = await seedLocation('storage');
  await seedManyKeys(placeId, input.keyCount, input.received);
  const opened = await runOpen(openCountBody([placeId]));
  const lines = await storedLines(opened.data.stockCountId);
  const varianceKeys = new Set(lines.slice(0, input.varianceCount).map((line) => line.stockKeyId));
  const countedByKey = new Map(
    lines.map((line) => [
      line.stockKeyId,
      varianceKeys.has(line.stockKeyId) ? input.varianceCounted : input.matchingCounted,
    ]),
  );
  await recordCountedByKey(opened.data.stockCountId, countedByKey);
  const reviewed = await finishCount(opened.data.stockCountId);
  return {
    placeId,
    stockCountId: opened.data.stockCountId,
    reviewed,
    lines,
    varianceKeys,
  };
}

describe('CNT-T05 post a stock count', () => {
  it('CNT-T05 TC1 posts variances as one adjustment, updates balances, releases the freeze and audits the count and the movement', async () => {
    const arranged = await openReviewedPlace(['5', '4', '3']);
    const [shortKey, gainKey, matchKey] = arranged.keyIds;
    if (!shortKey || !gainKey || !matchKey) {
      throw new Error('The opened count needs three stock keys.');
    }
    await recordCountedByKey(
      arranged.stockCountId,
      new Map([
        [shortKey, '3'],
        [gainKey, '7'],
        [matchKey, '3'],
      ]),
    );
    const reviewed = await finishCount(arranged.stockCountId);
    const posted = await runPost(postBody(arranged.stockCountId, reviewed.version));
    expect(posted.data.state).toBe('posted');
    expect(posted.data.movementIds).toHaveLength(1);
    const stored = await loadCount(arranged.stockCountId);
    expect(stored?.state).toBe('posted');
    expect(stored?.postedOn).toBe(POST_DATE);
    expect(stored?.postedMovementIds).toEqual(posted.data.movementIds);
    const movements = await adjustmentMovements();
    expect(movements).toHaveLength(1);
    expect(movements[0]?.reasonCode).toBe('count_variance');
    expect(movements[0]?.businessDate).toBe(POST_DATE);
    expect(movements[0]?.id).toBe(posted.data.movementIds[0]);
    const movementLines = await linesOfMovements(posted.data.movementIds);
    expect(movementLines).toHaveLength(2);
    expect(await balanceOf(shortKey)).toBe('3.000000');
    expect(await balanceOf(gainKey)).toBe('7.000000');
    expect(await balanceOf(matchKey)).toBe('3.000000');
    expect(
      (await storedPlaces(arranged.stockCountId)).every((place) => place.freezing === false),
    ).toBe(true);
    const countAudits = await auditOf('stock_count', arranged.stockCountId);
    expect(countAudits.some((row) => row.fieldName === 'state' && row.action === 'update')).toBe(
      true,
    );
    const movementId = posted.data.movementIds[0] ?? '';
    const movementAudits = await auditOf('movement', movementId);
    expect(movementAudits.some((row) => row.action === 'insert')).toBe(true);
  });

  it('CNT-T05 TC2 posts a matching count with no movement and releases the freeze', async () => {
    const arranged = await openReviewedPlace(['4', '2']);
    await recordCountedByKey(
      arranged.stockCountId,
      new Map([
        [arranged.keyIds[0] ?? '', '4'],
        [arranged.keyIds[1] ?? '', '2'],
      ]),
    );
    const reviewed = await finishCount(arranged.stockCountId);
    const before = await countRows(movement);
    const posted = await runPost(postBody(arranged.stockCountId, reviewed.version));
    expect(posted.data.state).toBe('posted');
    expect(posted.data.movementIds).toEqual([]);
    expect((await loadCount(arranged.stockCountId))?.postedMovementIds).toEqual([]);
    expect(await countRows(movement)).toBe(before);
    expect(await adjustmentMovements()).toHaveLength(0);
    expect(
      (await storedPlaces(arranged.stockCountId)).every((place) => place.freezing === false),
    ).toBe(true);
  });

  it('CNT-T05 TC3 lets a transfer post on a place after the count is posted', async () => {
    const arranged = await openReviewedPlace(['4']);
    const keyId = arranged.keyIds[0] ?? '';
    await recordCountedByKey(arranged.stockCountId, new Map([[keyId, '4']]));
    const reviewed = await finishCount(arranged.stockCountId);
    await runPost(postBody(arranged.stockCountId, reviewed.version));
    const destinationId = await seedLocation('storage');
    const transferred = await runCommand(transferCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: POST_DATE,
      lines: [{ stockKeyId: keyId, quantity: qty('1', UNIT), toLocationId: destinationId }],
    });
    expect(transferred.data.movementId).toBeTruthy();
    expect(await balanceOf(keyId)).toBe('3.000000');
  });

  it('CNT-T05 TC4 refuses posting when the poster recorded a line', async () => {
    const arranged = await openReviewedPlace(['4']);
    await recordCountedByKey(arranged.stockCountId, new Map([[arranged.keyIds[0] ?? '', '3']]));
    const reviewed = await finishCount(arranged.stockCountId);
    await expectCountRefusal(
      runPost(postBody(arranged.stockCountId, reviewed.version), { user: clerk() }),
      stockCountErrors.posterCounted.code,
    );
    expect((await loadCount(arranged.stockCountId))?.state).toBe('review');
  });

  it('CNT-T05 TC5 refuses a shortage on reserved stock and leaves the count in review', async () => {
    const arranged = await openReviewedPlace(['10']);
    const keyId = arranged.keyIds[0] ?? '';
    await recordCountedByKey(arranged.stockCountId, new Map([[keyId, '2']]));
    const reviewed = await finishCount(arranged.stockCountId);
    await setReserved(keyId, '6');
    const beforeMovements = await countRows(movement);
    await expectCountRefusal(
      runPost(postBody(arranged.stockCountId, reviewed.version)),
      'insufficient_stock',
      [keyId],
    );
    expect((await loadCount(arranged.stockCountId))?.state).toBe('review');
    expect(await countRows(movement)).toBe(beforeMovements);
    expect(await balanceOf(keyId)).toBe('10.000000');
    expect(
      (await storedPlaces(arranged.stockCountId)).every((place) => place.freezing === true),
    ).toBe(true);
  });

  it('CNT-T05 TC6 throws when a line balance no longer equals the expected quantity', async () => {
    const arranged = await openReviewedPlace(['4']);
    const keyId = arranged.keyIds[0] ?? '';
    await recordCountedByKey(arranged.stockCountId, new Map([[keyId, '3']]));
    const reviewed = await finishCount(arranged.stockCountId);
    await raiseOnHand(keyId, '9');
    const beforeMovements = await countRows(movement);
    try {
      await runPost(postBody(arranged.stockCountId, reviewed.version));
      expect.fail('expected the freeze did not hold');
    } catch (error) {
      if (!(error instanceof Error)) {
        throw error;
      }
      expect(error.message).toContain(keyId);
      expect(error.message).toContain('4.000000');
      expect(error.message).toContain('9.000000');
    }
    expect((await loadCount(arranged.stockCountId))?.state).toBe('review');
    expect(await countRows(movement)).toBe(beforeMovements);
    expect(await balanceOf(keyId)).toBe('9.000000');
  });

  it('CNT-T05 TC7 refuses a counting count and a stale version', async () => {
    const counting = await openReviewedPlace(['4']);
    await recordCountedByKey(counting.stockCountId, new Map([[counting.keyIds[0] ?? '', '4']]));
    const countingStored = await loadCount(counting.stockCountId);
    await expectCountRefusal(
      runPost(postBody(counting.stockCountId, countingStored?.version ?? 0)),
      stockCountErrors.stateNotAllowed.code,
      ['counting'],
    );

    const arranged = await openReviewedPlace(['4']);
    await recordCountedByKey(arranged.stockCountId, new Map([[arranged.keyIds[0] ?? '', '4']]));
    await finishCount(arranged.stockCountId);
    await expect(runPost(postBody(arranged.stockCountId, 1))).rejects.toMatchObject({
      code: 'WRITE-003',
    });
  });

  it('CNT-T05 TC8 returns the stored result for the same command id, refuses another body, and checks permission and branch scope', async () => {
    const arranged = await openReviewedPlace(['4']);
    await recordCountedByKey(arranged.stockCountId, new Map([[arranged.keyIds[0] ?? '', '3']]));
    const reviewed = await finishCount(arranged.stockCountId);
    const body = postBody(arranged.stockCountId, reviewed.version);
    const first = await runPost(body);
    const replay = await runPost(body);
    expect(replay.data).toEqual(first.data);
    await expect(runPost({ ...body, expectedVersion: reviewed.version + 1 })).rejects.toMatchObject(
      {
        code: 'idempotency_conflict',
      },
    );

    const permissionCount = await openReviewedPlace(['5']);
    await recordCountedByKey(
      permissionCount.stockCountId,
      new Map([[permissionCount.keyIds[0] ?? '', '5']]),
    );
    const permissionReviewed = await finishCount(permissionCount.stockCountId);
    await expect(
      runPost(postBody(permissionCount.stockCountId, permissionReviewed.version), {
        granted: new Set(),
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      runPost(postBody(permissionCount.stockCountId, permissionReviewed.version), {
        granted: COUNT_EDIT,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });

    const otherBranchUser = tenantBranchUser(homeTenant(database), 1);
    await expect(
      runPost(postBody(permissionCount.stockCountId, permissionReviewed.version), {
        user: otherBranchUser,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
  });

  it(
    'CNT-T05 TC9 posts 1200 variance lines as three adjustments of 500, 500 and 200, and a failure after batch 2 leaves no movement',
    async () => {
      const arranged = await openReviewedMany({
        keyCount: VARIANCE_LINE_COUNT_TC9 + MATCHING_LINE_COUNT_TC9,
        varianceCount: VARIANCE_LINE_COUNT_TC9,
        received: '2',
        matchingCounted: '2',
        varianceCounted: '1',
      });
      const commandId = uuidv7();
      const posted = await runPost(
        postBody(arranged.stockCountId, arranged.reviewed.version, { commandId }),
      );
      expect(posted.data.movementIds).toHaveLength(3);
      expect((await loadCount(arranged.stockCountId))?.state).toBe('posted');
      expect((await loadCount(arranged.stockCountId))?.postedMovementIds).toEqual(
        posted.data.movementIds,
      );
      const movements = await adjustmentMovements();
      expect(movements).toHaveLength(3);
      const lineCounts: number[] = [];
      const commandIds: string[] = [];
      for (const movementId of posted.data.movementIds) {
        const storedMovement = movements.find((row) => row.id === movementId);
        if (!storedMovement) {
          throw new Error(`The posted movement ${movementId} was not stored.`);
        }
        commandIds.push(storedMovement.commandId);
        lineCounts.push((await linesOfMovements([movementId])).length);
      }
      expect(lineCounts).toEqual([500, 500, 200]);
      const postedLines = await linesOfMovements(posted.data.movementIds);
      const matchingKeys = arranged.lines
        .map((line) => line.stockKeyId)
        .filter((stockKeyId) => !arranged.varianceKeys.has(stockKeyId));
      expect(
        postedLines.some(
          (line) =>
            matchingKeys.includes(line.fromStockKeyId) || matchingKeys.includes(line.toStockKeyId),
        ),
      ).toBe(false);
      expect(new Set(commandIds).size).toBe(3);
      expect(commandIds).toEqual([
        deriveCommandId(commandId, `count-variance-${FIRST_BATCH_NUMBER}`),
        deriveCommandId(commandId, `count-variance-${FIRST_BATCH_NUMBER + 1}`),
        deriveCommandId(commandId, `count-variance-${FIRST_BATCH_NUMBER + 2}`),
      ]);
      expect(deriveCommandId(commandId, `count-variance-${FIRST_BATCH_NUMBER}`)).toBe(
        commandIds[0],
      );

      const failing = await openReviewedMany({
        keyCount: VARIANCE_LINE_COUNT_TC9,
        varianceCount: VARIANCE_LINE_COUNT_TC9,
        received: '2',
        matchingCounted: '2',
        varianceCounted: '1',
      });
      const varianceLines = failing.lines.filter((line) =>
        failing.varianceKeys.has(line.stockKeyId),
      );
      const orderedKeys = [...varianceLines]
        .map((line) => line.stockKeyId)
        .sort((left, right) => left.localeCompare(right));
      const thirdBatchKey = orderedKeys[stockCountLimits.adjustmentLinesMax * 2] ?? '';
      await setReserved(thirdBatchKey, '2');
      const beforeMovements = await countRows(movement);
      await expectCountRefusal(
        runPost(postBody(failing.stockCountId, failing.reviewed.version)),
        'insufficient_stock',
        [thirdBatchKey],
      );
      expect((await loadCount(failing.stockCountId))?.state).toBe('review');
      expect(await countRows(movement)).toBe(beforeMovements);
      expect(await adjustmentMovements()).toHaveLength(3);
    },
    LARGE_TEST_TIMEOUT_MS,
  );

  it(
    'CNT-T05 TC10 posts 501 variance lines as two movements of 500 and 1, and 500 as one',
    async () => {
      const over = await openReviewedMany({
        keyCount: 501,
        varianceCount: 501,
        received: '2',
        matchingCounted: '2',
        varianceCounted: '1',
      });
      const postedOver = await runPost(postBody(over.stockCountId, over.reviewed.version));
      expect(postedOver.data.movementIds).toHaveLength(2);
      expect((await linesOfMovements([postedOver.data.movementIds[0] ?? ''])).length).toBe(500);
      expect((await linesOfMovements([postedOver.data.movementIds[1] ?? ''])).length).toBe(1);

      const exact = await openReviewedMany({
        keyCount: 500,
        varianceCount: 500,
        received: '2',
        matchingCounted: '2',
        varianceCounted: '1',
      });
      const postedExact = await runPost(postBody(exact.stockCountId, exact.reviewed.version));
      expect(postedExact.data.movementIds).toHaveLength(1);
      expect((await linesOfMovements(postedExact.data.movementIds)).length).toBe(500);
    },
    LARGE_TEST_TIMEOUT_MS,
  );

  it('CNT-T05 TC11 returns the stored movement ids on retry and refuses a different payload', async () => {
    const arranged = await openReviewedPlace(['5', '4']);
    await recordCountedByKey(
      arranged.stockCountId,
      new Map([
        [arranged.keyIds[0] ?? '', '3'],
        [arranged.keyIds[1] ?? '', '7'],
      ]),
    );
    const reviewed = await finishCount(arranged.stockCountId);
    const body = postBody(arranged.stockCountId, reviewed.version);
    const first = await runPost(body);
    const movementsAfter = await countRows(movement);
    const replay = await runPost(body);
    expect(replay.data).toEqual(first.data);
    expect(replay.data.movementIds).toEqual(first.data.movementIds);
    expect(await countRows(movement)).toBe(movementsAfter);
    await expect(runPost({ ...body, stockCountId: uuidv7() })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it(
    'CNT-T05 TC12 rolls back the first batch when the second batch is short of reserved stock',
    async () => {
      const placeId = await seedLocation('storage');
      await seedManyKeys(placeId, 501, '10');
      const opened = await runOpen(openCountBody([placeId]));
      const lines = await storedLines(opened.data.stockCountId);
      const orderedKeys = [...lines]
        .map((line) => line.stockKeyId)
        .sort((left, right) => left.localeCompare(right));
      const secondBatchKey = orderedKeys[stockCountLimits.adjustmentLinesMax] ?? '';
      await recordCountedByKey(
        opened.data.stockCountId,
        new Map(
          lines.map((line) => [line.stockKeyId, line.stockKeyId === secondBatchKey ? '2' : '9']),
        ),
      );
      const reviewed = await finishCount(opened.data.stockCountId);
      await setReserved(secondBatchKey, '6');
      const beforeMovements = await countRows(movement);
      const beforeBalances = await asUser(database, clerk(), (tx) =>
        tx
          .select({ stockKeyId: balance.stockKeyId, qtyBase: balance.qtyBase })
          .from(balance)
          .where(
            inArray(
              balance.stockKeyId,
              lines.map((line) => line.stockKeyId),
            ),
          ),
      );
      await expectCountRefusal(
        runPost(postBody(opened.data.stockCountId, reviewed.version)),
        'insufficient_stock',
        [secondBatchKey],
      );
      expect((await loadCount(opened.data.stockCountId))?.state).toBe('review');
      expect(await countRows(movement)).toBe(beforeMovements);
      const afterBalances = await asUser(database, clerk(), (tx) =>
        tx
          .select({ stockKeyId: balance.stockKeyId, qtyBase: balance.qtyBase })
          .from(balance)
          .where(
            inArray(
              balance.stockKeyId,
              lines.map((line) => line.stockKeyId),
            ),
          ),
      );
      const byKey = (
        rows: readonly { stockKeyId: string; qtyBase: string }[],
      ): Record<string, string> =>
        Object.fromEntries(rows.map((row) => [row.stockKeyId, row.qtyBase]));
      expect(byKey(afterBalances)).toEqual(byKey(beforeBalances));
    },
    LARGE_TEST_TIMEOUT_MS,
  );

  it('#1549 TC5 posts the variance of expired stock', async () => {
    const place = await seedLocation('storage');
    const { stockKeyId } = await receiveLot(place, YESTERDAY);
    const { data: opened } = await runOpen(openCountBody([place]));
    const [countLine] = await storedLines(opened.stockCountId);
    await runRecord(
      recordCountBody(opened.stockCountId, [
        { countLineId: countLine?.id ?? '', counted: qty('8', 'KGM') },
      ]),
    );
    const counted = await loadCount(opened.stockCountId);
    await runFinish(finishBody(opened.stockCountId, counted?.version ?? 0));
    const finished = await loadCount(opened.stockCountId);

    await executeCommand(
      await callerOf(approver(), COUNT_APPROVE),
      postStockCountCommand({ branchId: branchId(), ports: portsToday }),
      postBody(opened.stockCountId, finished?.version ?? 0),
    );

    expect(await balanceOf(stockKeyId)).toBe('8.000000');
  });
});
