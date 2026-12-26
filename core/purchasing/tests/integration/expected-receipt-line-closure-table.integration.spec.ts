import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
} from '@loomtiq/testing';
import { expectedReceiptLineClosure } from '../../infra/line-progress-schema';
import { insertClosure, insertDocumentChain, writerAt, type Writer } from './purchasing-fixtures';

const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
const INSUFFICIENT_PRIVILEGE = '42501';

const database = useTestDatabase();

function homeTenant(): SeededTenant {
  const [tenant] = database.fixture.tenants;
  if (!tenant) {
    throw new Error('the closure specs need a seeded tenant');
  }
  return tenant;
}

function inTenant<T>(tenant: SeededTenant, work: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, tenant.users.corporate, work);
}

/** Closes the rest of the one line of a new expected receipt at the writer's branch. */
async function closeNewLine(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof expectedReceiptLineClosure.$inferInsert> = {},
): Promise<string> {
  const { expectedReceiptId, expectedLineId } = await insertDocumentChain(tx, writer);
  return insertClosure(tx, writer, {
    expectedReceiptId,
    expectedReceiptLineId: expectedLineId,
    ...overrides,
  });
}

function findClosure(tx: AppDatabase, id: string) {
  return tx.select().from(expectedReceiptLineClosure).where(eq(expectedReceiptLineClosure.id, id));
}

// #2086 TC6 and TC7: two-tenant isolation, and the app role cannot update a row.
defineAppendOnlyTenantIsolation({
  name: '#2086 TC6 purchasing.expected_receipt_line_closure',
  schema: 'purchasing',
  table: 'expected_receipt_line_closure',
  ownership: 'branch',
  insertOwn: (tx, tenant) => closeNewLine(tx, writerAt(tenant, 0)),
  readById: async (tx, id) => (await findClosure(tx, id))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx
      .update(expectedReceiptLineClosure)
      .set({ decision: 'accept' })
      .where(eq(expectedReceiptLineClosure.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    // Without real parents, so that the refusal comes from this table and not from one of theirs.
    await insertClosure(tx, writerAt(victim, 0), {
      expectedReceiptId: uuidv7(),
      expectedReceiptLineId: uuidv7(),
    });
  },
});

describe('closed rests of an expected receipt', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2086 TC7 refuses to change or delete a stored row', async () => {
    const tenant = homeTenant();
    const id = await inTenant(tenant, (tx) => closeNewLine(tx, writerAt(tenant, 0)));
    const isStored = eq(expectedReceiptLineClosure.id, id);

    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      inTenant(tenant, (tx) =>
        tx.update(expectedReceiptLineClosure).set({ quantityValue: '2' }).where(isStored),
      ),
    );
    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      inTenant(tenant, (tx) => tx.delete(expectedReceiptLineClosure).where(isStored)),
    );
  });

  it.each([
    ['a decision that sends goods back', { decision: 'return' }],
    ['a rest that is kept open', { decision: 'keep_open' }],
    ['a quantity of zero', { quantityValue: '0' }],
    ['a quantity below zero', { quantityValue: '-1' }],
    ['no reason', { reasonCode: '' }],
    ['a reason of 41 characters', { reasonCode: 'r'.repeat(41) }],
  ])('#2086 TC9 refuses %s', async (_what, overrides) => {
    const tenant = homeTenant();

    await expectPostgres(CHECK_VIOLATION, () =>
      inTenant(tenant, (tx) => closeNewLine(tx, writerAt(tenant, 0), overrides)),
    );
  });

  it('#2086 TC10 refuses a line of another branch', async () => {
    const tenant = homeTenant();

    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      inTenant(tenant, async (tx) => {
        const elsewhere = await insertDocumentChain(tx, writerAt(tenant, 1));
        return closeNewLine(tx, writerAt(tenant, 0), {
          expectedReceiptLineId: elsewhere.expectedLineId,
        });
      }),
    );
  });
});
