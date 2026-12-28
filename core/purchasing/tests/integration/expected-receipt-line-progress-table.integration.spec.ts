import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
} from '@loomtiq/testing';
import { expectedReceiptLineProgress } from '../../infra/line-progress-schema';
import {
  insertDocumentChain,
  insertLineProgress,
  writerAt,
  type Writer,
} from './purchasing-fixtures';

const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';

const database = useTestDatabase();

function homeTenant(): SeededTenant {
  const [tenant] = database.fixture.tenants;
  if (!tenant) {
    throw new Error('the line progress specs need a seeded tenant');
  }
  return tenant;
}

function inHomeTenant<T>(work: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, homeTenant().users.corporate, work);
}

/** Stores the progress of the one line of a new expected receipt at the writer's branch. */
async function storeProgressOfNewLine(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof expectedReceiptLineProgress.$inferInsert> = {},
): Promise<string> {
  const { expectedReceiptId, expectedLineId } = await insertDocumentChain(tx, writer);
  return insertLineProgress(tx, writer, {
    expectedReceiptId,
    expectedReceiptLineId: expectedLineId,
    ...overrides,
  });
}

defineTenantIsolation({
  name: '#2087 TC1 purchasing.expected_receipt_line_progress',
  schema: 'purchasing',
  table: 'expected_receipt_line_progress',
  ownership: 'branch',
  insertOwn: (tx, tenant) => storeProgressOfNewLine(tx, writerAt(tenant, 0)),
  readById: async (tx, id) =>
    (
      await tx
        .select()
        .from(expectedReceiptLineProgress)
        .where(eq(expectedReceiptLineProgress.id, id))
    )[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(expectedReceiptLineProgress)
        .set({ stillExpectedValue: '0' })
        .where(eq(expectedReceiptLineProgress.id, id))
        .returning({ id: expectedReceiptLineProgress.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    // Without real parents, so that the refusal comes from this table and not from one of theirs.
    await insertLineProgress(tx, writerAt(victim, 0), {
      expectedReceiptId: uuidv7(),
      expectedReceiptLineId: uuidv7(),
    });
  },
});

describe('progress of an expected receipt line', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2087 TC2 refuses a second row for one line', async () => {
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inHomeTenant(async (tx) => {
        const writer = writerAt(homeTenant(), 0);
        const { expectedReceiptId, expectedLineId } = await insertDocumentChain(tx, writer);
        const line = { expectedReceiptId, expectedReceiptLineId: expectedLineId };
        await insertLineProgress(tx, writer, line);
        await insertLineProgress(tx, writer, line);
      }),
    );
  });

  it.each([
    ['a declared quantity below zero', { declaredValue: '-1', stillExpectedValue: '0' }],
    ['a received quantity below zero', { receivedValue: '-1' }],
    ['a closed quantity below zero', { closedValue: '-1' }],
    ['a still expected quantity below zero', { stillExpectedValue: '-1' }],
    ['more still expected than declared', { declaredValue: '86', stillExpectedValue: '86.000001' }],
  ])('#2087 TC3 refuses %s', async (_what, overrides) => {
    await expectPostgres(CHECK_VIOLATION, () =>
      inHomeTenant((tx) => storeProgressOfNewLine(tx, writerAt(homeTenant(), 0), overrides)),
    );
  });

  it('#2087 TC5 refuses a line of another branch', async () => {
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      inHomeTenant(async (tx) => {
        const elsewhere = await insertDocumentChain(tx, writerAt(homeTenant(), 1));
        return storeProgressOfNewLine(tx, writerAt(homeTenant(), 0), {
          expectedReceiptLineId: elsewhere.expectedLineId,
        });
      }),
    );
  });
});
