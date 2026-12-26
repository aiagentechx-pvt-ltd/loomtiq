import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { asUser, type TestDatabase } from '@loomtiq/testing';
import {
  stockCount,
  stockCountItem,
  stockCountLine,
  stockCountLocation,
} from '../../infra/stock-count-schema';
import { location } from '../../infra/schema';
import { homeTenant } from './branch-fixture';
import { receiveStockCommand } from '../../index';
import {
  branchId,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
} from './inventory-fixtures';

export const STOCK_COUNT_BUSINESS_DATE = '2026-12-14';
export const COUNT_SAVE = new Set(['inventory.stock-count.save']);
export const COUNT_EDIT = new Set(['inventory.stock-count.edit']);
export const COUNT_CANCEL = new Set(['inventory.stock-count.cancel']);
const RECORD_LINES_MAX = 500;

const openedAt = new Date('2026-12-14T08:00:00Z');

export type StockCountFixtureState = 'counting' | 'review' | 'posted' | 'cancelled';

export interface InsertedStockCount {
  readonly id: string;
  readonly number: string;
}

function freezingOf(state: StockCountFixtureState): boolean {
  return state === 'counting' || state === 'review';
}

function stateFields(state: StockCountFixtureState, postedOn: string) {
  if (state === 'review') {
    return { state, finishedAt: openedAt, finishedByName: 'Sample Counter' };
  }
  if (state === 'posted') {
    return {
      state,
      finishedAt: openedAt,
      finishedByName: 'Sample Counter',
      postedOn,
      postedAt: openedAt,
      postedByName: 'Sample Approver',
    };
  }
  if (state === 'cancelled') {
    return { state, cancelReasonCode: 'entered_in_error' };
  }
  return { state };
}

/** Inserts a count into the T01 tables until opening (T03) exists. */
export async function insertStockCount(
  database: TestDatabase,
  input: {
    readonly locationIds: readonly string[];
    readonly state?: StockCountFixtureState;
    readonly number?: string;
    readonly itemIds?: readonly string[];
    readonly onBranch?: 0 | 1;
    readonly postedOn?: string;
  },
): Promise<InsertedStockCount> {
  const state = input.state ?? 'counting';
  const onBranch = input.onBranch ?? 0;
  const user = clerk();
  const id = uuidv7();
  // Outside the CNT-{seq:5} series, so a count the series numbers later never collides with it.
  const number = input.number ?? `CNT-FIXTURE-${id.slice(-12)}`;
  const firstLocationId = input.locationIds[0];
  if (firstLocationId === undefined) {
    throw new Error('A stock count fixture needs at least one place.');
  }
  await asUser(database, user, async (tx) => {
    const [place] = await tx
      .select({ branchId: location.branchId })
      .from(location)
      .where(eq(location.id, firstLocationId));
    if (!place) {
      throw new Error(`The fixture has no place ${firstLocationId}.`);
    }
    const stamp = {
      tenantId: user.tenantId,
      branchId: place.branchId ?? branchId(onBranch),
      createdBy: user.id,
      updatedBy: user.id,
    };
    await tx.insert(stockCount).values({
      ...stamp,
      id,
      number,
      blind: false,
      openedOn: '2026-12-14',
      frozenAt: openedAt,
      openedByName: 'Sample Clerk',
      ...stateFields(state, input.postedOn ?? '2026-12-14'),
    });
    await tx.insert(stockCountLocation).values(
      input.locationIds.map((locationId) => ({
        ...stamp,
        id: uuidv7(),
        stockCountId: id,
        locationId,
        named: true,
        freezing: freezingOf(state),
      })),
    );
    const itemIds = input.itemIds ?? [];
    if (itemIds.length === 0) {
      return;
    }
    await tx.insert(stockCountItem).values(
      itemIds.map((itemId) => ({
        ...stamp,
        id: uuidv7(),
        stockCountId: id,
        itemId,
      })),
    );
  });
  return { id, number };
}

// Count numbers are unique per tenant, so each company's series needs its own prefix.
const countPrefixByBranch = ['CNT', 'CNB'] as const;

/** The `stock_count` series of the company that owns the tenant's branch at `branchIndex`, as `CNT-00001` or `CNB-00001`. */
export async function seedStockCountSeries(
  database: TestDatabase,
  branchIndex: 0 | 1 = 0,
): Promise<void> {
  const user = clerk();
  const companyId = homeTenant(database).branches[branchIndex]?.companyId ?? '';
  await asUser(database, user, (tx) =>
    saveSeries(tx, {
      tenantId: user.tenantId,
      actorId: user.id,
      companyId,
      documentType: 'stock_count',
      prefix: countPrefixByBranch[branchIndex],
      template: '{prefix}-{seq:5}',
    }),
  );
}

export async function readStoredCount(database: TestDatabase, id: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({
        id: stockCount.id,
        state: stockCount.state,
        version: stockCount.version,
        finishedAt: stockCount.finishedAt,
        finishedByName: stockCount.finishedByName,
        cancelReasonCode: stockCount.cancelReasonCode,
      })
      .from(stockCount)
      .where(eq(stockCount.id, id)),
  );
  return rows[0];
}

export async function readStoredLines(database: TestDatabase, stockCountId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({
        id: stockCountLine.id,
        lineNo: stockCountLine.lineNo,
        stockKeyId: stockCountLine.stockKeyId,
        countedValue: stockCountLine.countedValue,
        countedUnit: stockCountLine.countedUnit,
        countedBase: stockCountLine.countedBase,
        countedById: stockCountLine.countedById,
        countedByName: stockCountLine.countedByName,
        countedAt: stockCountLine.countedAt,
      })
      .from(stockCountLine)
      .where(eq(stockCountLine.stockCountId, stockCountId))
      .orderBy(stockCountLine.lineNo),
  );
}

export async function readStoredPlaces(database: TestDatabase, stockCountId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({
        locationId: stockCountLocation.locationId,
        freezing: stockCountLocation.freezing,
      })
      .from(stockCountLocation)
      .where(eq(stockCountLocation.stockCountId, stockCountId)),
  );
}

export async function placeCodeOf(database: TestDatabase, locationId: string): Promise<string> {
  const [place] = await asUser(database, clerk(), (tx) =>
    tx.select({ code: location.code }).from(location).where(eq(location.id, locationId)),
  );
  if (!place) {
    throw new Error(`The fixture has no place ${locationId}.`);
  }
  return place.code;
}

export function openBody(locationIds: readonly string[], overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: STOCK_COUNT_BUSINESS_DATE,
    locationIds: [...locationIds],
    itemIds: [],
    blind: false,
    ...overrides,
  };
}

export function recordBody(
  stockCountId: string,
  lines: readonly { countLineId: string; counted: { value: string; unit: string } }[],
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: STOCK_COUNT_BUSINESS_DATE,
    stockCountId,
    lines: [...lines],
    ...overrides,
  };
}

export function finishBody(
  stockCountId: string,
  expectedVersion: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: STOCK_COUNT_BUSINESS_DATE,
    stockCountId,
    expectedVersion,
    ...overrides,
  };
}

export function cancelBody(
  stockCountId: string,
  expectedVersion: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: STOCK_COUNT_BUSINESS_DATE,
    stockCountId,
    expectedVersion,
    reasonCode: 'entered_in_error',
    ...overrides,
  };
}

export function postBody(
  stockCountId: string,
  expectedVersion: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: STOCK_COUNT_BUSINESS_DATE,
    stockCountId,
    expectedVersion,
    ...overrides,
  };
}

export async function receiveAt(input: {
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

export async function receiveMany(placeId: string, keyCount: number): Promise<void> {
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

export async function recordAllLines(input: {
  runRecord: (body: unknown) => Promise<unknown>;
  stockCountId: string;
  lines: readonly { id: string }[];
  counted: { value: string; unit: string };
}) {
  for (let start = 0; start < input.lines.length; start += RECORD_LINES_MAX) {
    const chunk = input.lines.slice(start, start + RECORD_LINES_MAX);
    await input.runRecord(
      recordBody(
        input.stockCountId,
        chunk.map((line) => ({ countLineId: line.id, counted: input.counted })),
      ),
    );
  }
}

interface OneLineCountInput {
  readonly state?: StockCountFixtureState;
  readonly postedOn?: string;
  readonly counted?: string;
  readonly onBranch?: 0 | 1;
}

/** Stores a count of one line whose record says 5. */
export async function seedOneLineCount(
  database: TestDatabase,
  { state = 'posted', postedOn, counted = '5', onBranch = 0 }: OneLineCountInput = {},
): Promise<void> {
  const locationId = await seedLocation('storage', onBranch);
  const itemId = await seedItem({ unit: 'NAR' });
  const received = await receiveStockAt(itemId, locationId, { ...qty('5', 'NAR'), onBranch });
  const { id } = await insertStockCount(database, {
    locationIds: [locationId],
    state,
    onBranch,
    postedOn,
  });
  const user = clerk();
  await asUser(database, user, (tx) =>
    tx.insert(stockCountLine).values({
      tenantId: user.tenantId,
      branchId: branchId(onBranch),
      createdBy: user.id,
      updatedBy: user.id,
      stockCountId: id,
      lineNo: 1,
      stockKeyId: received.data.lines[0]?.toStockKeyId ?? '',
      expectedBase: '5',
      countedValue: counted,
      countedUnit: 'NAR',
      countedBase: counted,
      countedById: user.id,
      countedByName: 'Sample Counter',
      countedAt: openedAt,
    }),
  );
}
