import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type AppendOnlyTenantIsolationSubject,
  type SeededTenant,
} from '@loomtiq/testing';
import { goodsReceiptPackageIssue } from '../../infra/declared-package-schema';
import { insertPackageIssue, type NewPackageIssue } from '../../infra/package-issue-repository';
import { packageIssueBy } from './package-issue-fixture';
import {
  insertDeclaredPackage,
  insertDocumentChain,
  writerAt,
  type Writer,
} from './purchasing-fixtures';

const database = useTestDatabase();

function homeTenant(): SeededTenant {
  const [tenant] = database.fixture.tenants;
  if (!tenant) {
    throw new Error('the package issue specs need a seeded tenant');
  }
  return tenant;
}

function inTenant<T>(tenant: SeededTenant, work: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, tenant.users.corporate, work);
}

/** Flags one declared package of a draft receipt at the writer's branch. */
async function insertIssue(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<NewPackageIssue> = {},
): Promise<string> {
  const chain = await insertDocumentChain(tx, writer);
  const expectedReceiptUnitId = await insertDeclaredPackage(tx, writer, {
    expectedReceiptId: chain.expectedReceiptId,
    expectedReceiptLineId: chain.expectedLineId,
    typeKey: 'unit_a',
    label: 'PKG-000001',
  });
  return insertPackageIssue(tx, {
    ...packageIssueBy(writer, { goodsReceiptId: chain.receiptId, expectedReceiptUnitId }),
    ...overrides,
  });
}

function findIssue(tx: AppDatabase, issueId: string) {
  return tx.select().from(goodsReceiptPackageIssue).where(eq(goodsReceiptPackageIssue.id, issueId));
}

const issueSubject: AppendOnlyTenantIsolationSubject = {
  name: '#1749 TC1 purchasing.goods_receipt_package_issue',
  schema: 'purchasing',
  table: 'goods_receipt_package_issue',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertIssue(tx, writerAt(tenant, 0)),
  readById: async (tx, id) => (await findIssue(tx, id))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx
      .update(goodsReceiptPackageIssue)
      .set({ flaggedByName: 'Someone Else' })
      .where(eq(goodsReceiptPackageIssue.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    // Without real parents, so that the refusal comes from this table and not from one of theirs.
    await insertPackageIssue(
      tx,
      packageIssueBy(writerAt(victim, 0), {
        goodsReceiptId: uuidv7(),
        expectedReceiptUnitId: uuidv7(),
      }),
    );
  },
};

// #1749 TC1 and TC3: two-tenant isolation, and the app role cannot update a row.
defineAppendOnlyTenantIsolation(issueSubject);

describe('package issues', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1749 TC1 reads a flagged package back with its reason, photos, person and time', async () => {
    const tenant = homeTenant();
    const photoAttachmentIds = [uuidv7(), uuidv7()];
    const flaggedBy = { id: uuidv7(), name: 'Second Clerk' };

    const [issue] = await inTenant(tenant, async (tx) =>
      findIssue(
        tx,
        await insertIssue(tx, writerAt(tenant, 0), { photoAttachmentIds, by: flaggedBy }),
      ),
    );

    expect(issue).toMatchObject({
      reasonCode: 'reason_a',
      photoAttachmentIds,
      flaggedAt: expect.any(Date) as Date,
      flaggedById: flaggedBy.id,
      flaggedByName: flaggedBy.name,
    });
  });

  it('#1749 TC3 refuses to delete a stored issue', async () => {
    const tenant = homeTenant();
    const issueId = await inTenant(tenant, (tx) => insertIssue(tx, writerAt(tenant, 0)));

    await expectPostgres('42501', () =>
      inTenant(tenant, (tx) =>
        tx.delete(goodsReceiptPackageIssue).where(eq(goodsReceiptPackageIssue.id, issueId)),
      ),
    );
  });

  it('refuses an empty reason, one that is too long, and a sixth photo', async () => {
    const tenant = homeTenant();
    const flagWith = (overrides: Partial<NewPackageIssue>) =>
      inTenant(tenant, (tx) => insertIssue(tx, writerAt(tenant, 0), overrides));

    await expectPostgres('23514', () => flagWith({ reasonCode: '' }));
    await expectPostgres('23514', () => flagWith({ reasonCode: 'r'.repeat(41) }));
    await expectPostgres('23514', () =>
      flagWith({ photoAttachmentIds: Array.from({ length: 6 }, () => uuidv7()) }),
    );
  });
});
