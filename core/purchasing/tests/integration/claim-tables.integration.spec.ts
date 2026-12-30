import { eq } from 'drizzle-orm';
import { uuidv7, withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
} from '@loomtiq/testing';
import {
  goodsReceiptClaimReplacement,
  supplierClaim,
  supplierClaimEntry,
} from '../../infra/claim-schema';
import {
  insertClaim,
  insertClaimEntry,
  insertClaimOf,
  insertClaimReplacement,
} from './claim-fixture';
import { insertSupplierUserRow } from './party-scope.sql-escape';
import { insertClosure, insertDocumentChain, writerAt, type Writer } from './purchasing-fixtures';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';

const database = useTestDatabase();

function homeTenant(): SeededTenant {
  const [tenant] = database.fixture.tenants;
  if (!tenant) {
    throw new Error('the claim specs need a seeded tenant');
  }
  return tenant;
}

function inHomeTenant<T>(work: (tx: AppDatabase, writer: Writer) => Promise<T>): Promise<T> {
  const tenant = homeTenant();
  return asUser(database, tenant.users.corporate, (tx) => work(tx, writerAt(tenant, 0)));
}

async function insertReplacementOfNewClaim(tx: AppDatabase, writer: Writer): Promise<string> {
  const { claimId, documents } = await insertClaim(tx, writer);
  return insertClaimReplacement(tx, writer, {
    goodsReceiptLineId: documents.receiptLineId,
    supplierClaimId: claimId,
  });
}

// The foreign rows below have no real parents, so that the refusal comes from the table under test.
defineTenantIsolation({
  name: '#2413 TC1 purchasing.supplier_claim',
  schema: 'purchasing',
  table: 'supplier_claim',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => (await insertClaim(tx, writerAt(tenant, 0))).claimId,
  readById: async (tx, id) =>
    (await tx.select().from(supplierClaim).where(eq(supplierClaim.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(supplierClaim)
        .set({ openValue: '0', status: 'settled' })
        .where(eq(supplierClaim.id, id))
        .returning({ id: supplierClaim.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    const of = { orderLineId: uuidv7(), receiptId: uuidv7(), discrepancyId: uuidv7() };
    await insertClaimOf(tx, writerAt(victim, 0), { of });
  },
});

defineAppendOnlyTenantIsolation({
  name: '#2413 TC1 purchasing.supplier_claim_entry',
  schema: 'purchasing',
  table: 'supplier_claim_entry',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => {
    const writer = writerAt(tenant, 0);
    const { claimId } = await insertClaim(tx, writer);
    return insertClaimEntry(tx, writer, { supplierClaimId: claimId });
  },
  readById: async (tx, id) =>
    (await tx.select().from(supplierClaimEntry).where(eq(supplierClaimEntry.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(supplierClaimEntry).set({ quantityValue: '1' }).where(eq(supplierClaimEntry.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertClaimEntry(tx, writerAt(victim, 0), { supplierClaimId: uuidv7() });
  },
});

defineTenantIsolation({
  name: '#2413 TC1 purchasing.goods_receipt_claim_replacement',
  schema: 'purchasing',
  table: 'goods_receipt_claim_replacement',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertReplacementOfNewClaim(tx, writerAt(tenant, 0)),
  readById: async (tx, id) =>
    (
      await tx
        .select()
        .from(goodsReceiptClaimReplacement)
        .where(eq(goodsReceiptClaimReplacement.id, id))
    )[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(goodsReceiptClaimReplacement)
        .set({ quantityValue: '1' })
        .where(eq(goodsReceiptClaimReplacement.id, id))
        .returning({ id: goodsReceiptClaimReplacement.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertClaimReplacement(tx, writerAt(victim, 0), {
      goodsReceiptLineId: uuidv7(),
      supplierClaimId: uuidv7(),
    });
  },
});

describe('claims against a supplier', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2413 TC2 refuses to delete an entry of a claim', async () => {
    const entryId = await inHomeTenant(async (tx, writer) => {
      const { claimId } = await insertClaim(tx, writer);
      return insertClaimEntry(tx, writer, { supplierClaimId: claimId });
    });

    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      inHomeTenant((tx) => tx.delete(supplierClaimEntry).where(eq(supplierClaimEntry.id, entryId))),
    );
  });

  it('#2413 TC3 refuses a second claim of one discrepancy', async () => {
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inHomeTenant(async (tx, writer) => {
        const { documents } = await insertClaim(tx, writer);
        await insertClaimOf(tx, writer, { of: documents });
      }),
    );
  });

  it('#2413 TC3 takes one claim of a closed rest, and refuses a second', async () => {
    await expectPostgres(UNIQUE_VIOLATION, () =>
      inHomeTenant(async (tx, writer) => {
        const documents = await insertDocumentChain(tx, writer);
        const expectedReceiptLineClosureId = await insertClosure(tx, writer, {
          expectedReceiptId: documents.expectedReceiptId,
          expectedReceiptLineId: documents.expectedLineId,
        });
        const overrides = {
          goodsReceiptId: null,
          goodsReceiptDiscrepancyId: null,
          expectedReceiptLineClosureId,
        };
        const claimId = await insertClaimOf(tx, writer, { of: documents, overrides });
        expect(claimId).toBeDefined();
        await insertClaimOf(tx, writer, { of: documents, overrides });
      }),
    );
  });

  it('#2413 TC3 refuses a claim without a source, or of a goods receipt without its discrepancy', async () => {
    for (const overrides of [
      { goodsReceiptId: null, goodsReceiptDiscrepancyId: null },
      { goodsReceiptDiscrepancyId: null },
      { goodsReceiptId: null },
    ]) {
      await expectPostgres(CHECK_VIOLATION, () =>
        inHomeTenant((tx, writer) => insertClaim(tx, writer, overrides)),
      );
    }
  });

  it.each([
    ['open below its quantity', { status: 'open', openValue: '9' }],
    ['partly settled with all of it open', { status: 'partly_settled', openValue: '10' }],
    ['partly settled with nothing open', { status: 'partly_settled', openValue: '0' }],
    ['settled with some of it open', { status: 'settled', openValue: '1' }],
    ['withdrawn with some of it open', { status: 'withdrawn', openValue: '1' }],
    ['more open than was claimed', { status: 'partly_settled', openValue: '11' }],
    ['less than nothing open', { status: 'settled', openValue: '-1' }],
    ['a claim of nothing', { quantityValue: '0', openValue: '0' }],
    ['a state it does not have', { status: 'closed', openValue: '0' }],
  ])('#2413 TC4 refuses a claim that is %s', async (_what, overrides) => {
    await expectPostgres(CHECK_VIOLATION, () =>
      inHomeTenant((tx, writer) => insertClaim(tx, writer, overrides)),
    );
  });

  it('#2413 TC5 keeps the goods receipt of a claim settled with goods', async () => {
    const stored = await inHomeTenant(async (tx, writer) => {
      const { claimId, documents } = await insertClaim(tx, writer);
      await insertClaimEntry(tx, writer, {
        supplierClaimId: claimId,
        kind: 'settled_with_goods',
        goodsReceiptId: documents.receiptId,
        reason: null,
      });
      return tx.select().from(supplierClaimEntry);
    });

    expect(stored).toEqual([expect.objectContaining({ kind: 'settled_with_goods', reason: null })]);
  });

  it.each([
    ['settled with goods and no goods receipt', { kind: 'settled_with_goods', reason: null }],
    ['settled with goods for a reason', { kind: 'settled_with_goods' }],
    ['settled without goods and no reason', { kind: 'settled_without_goods', reason: null }],
    ['withdrawn with an empty reason', { kind: 'withdrawn', reason: '' }],
    ['settled for nothing', { quantityValue: '0' }],
  ])('#2413 TC5 refuses an entry %s', async (_what, overrides) => {
    await expectPostgres(CHECK_VIOLATION, () =>
      inHomeTenant(async (tx, writer) => {
        const { claimId } = await insertClaim(tx, writer);
        await insertClaimEntry(tx, writer, { supplierClaimId: claimId, ...overrides });
      }),
    );
  });

  it('#2413 TC5 refuses a withdrawal that names a goods receipt', async () => {
    await expectPostgres(CHECK_VIOLATION, () =>
      inHomeTenant(async (tx, writer) => {
        const { claimId, documents } = await insertClaim(tx, writer);
        await insertClaimEntry(tx, writer, {
          supplierClaimId: claimId,
          kind: 'withdrawn',
          goodsReceiptId: documents.receiptId,
        });
      }),
    );
  });
});

describe('claims in a supplier session', () => {
  beforeEach(async () => {
    await database.reset();
  });

  /** Runs as a user of the supplier whom the claim is against. */
  async function asClaimedSupplier<T>(
    run: (tx: AppDatabase, claim: Awaited<ReturnType<typeof insertClaim>>) => Promise<T>,
  ): Promise<T> {
    const tenant = homeTenant();
    const supplierId = uuidv7();
    const userId = uuidv7();
    const claim = await inHomeTenant(async (tx, writer) => {
      const inserted = await insertClaim(tx, writer, { supplierId });
      await insertClaimEntry(tx, writer, { supplierClaimId: inserted.claimId });
      await insertClaimReplacement(tx, writer, {
        goodsReceiptLineId: inserted.documents.receiptLineId,
        supplierClaimId: inserted.claimId,
      });
      await insertSupplierUserRow(tx, { tenantId: tenant.id, userId, supplierId });
      return inserted;
    });
    const scope = {
      tenantId: tenant.id,
      branchIds: tenant.branches.map((branch) => branch.id),
      companyIds: tenant.companies.map((company) => company.id),
      userId,
    };
    return withTenantTransaction(database.app, scope, (tx) => run(tx, claim));
  }

  it('#2413 TC6 reads no claim, no entry and no replacement', async () => {
    const seen = await asClaimedSupplier(async (tx) => [
      ...(await tx.select({ id: supplierClaim.id }).from(supplierClaim)),
      ...(await tx.select({ id: supplierClaimEntry.id }).from(supplierClaimEntry)),
      ...(await tx
        .select({ id: goodsReceiptClaimReplacement.id })
        .from(goodsReceiptClaimReplacement)),
    ]);

    expect(seen).toEqual([]);
  });

  it('#2413 TC6 writes no entry', async () => {
    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      asClaimedSupplier((tx, { claimId }) =>
        insertClaimEntry(tx, writerAt(homeTenant(), 0), { supplierClaimId: claimId }),
      ),
    );
  });
});
