import { eq } from 'drizzle-orm';
import { pgSchema, text, type PgColumn, type PgTable } from 'drizzle-orm/pg-core';
import { gateVisitDetailsSchema } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectPostgres,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import {
  gateVisit,
  gateVisitCheck,
  gateVisitExpectedReceipt,
  gateVisitPhoto,
} from '../../infra/schema';
import { database, home, insertVisitIn, storeGateOut, storeVisit } from './gate-fixture';

/** PostgreSQL's own list of indexes, each with the statement that creates it. */
const indexCatalogue = pgSchema('pg_catalog').table('pg_indexes', {
  name: text('indexname').notNull(),
  definition: text('indexdef').notNull(),
});

type IdentifiedTable = PgTable & { id: PgColumn; updatedBy: PgColumn };

/** A visit with one link, one check and one photo at the tenant's first branch. Gives the visit id. */
function insertVisitFor(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  return insertVisitIn(tx, tenant.users.corporate, {
    branchId: tenant.branches[0]?.id ?? '',
    expectedReceiptIds: [uuidv7()],
    gateInAt: new Date(),
    details: gateVisitDetailsSchema.parse({
      checks: [{ key: 'seal_intact', passed: true }],
      photoFileIds: [uuidv7()],
    }),
  });
}

function isolationSubject(
  table: IdentifiedTable,
  name: string,
  pickId: (tx: AppDatabase, gateVisitId: string) => Promise<string>,
): TenantIsolationSubject {
  return {
    name: `gate.${name}`,
    schema: 'gate',
    table: name,
    ownership: 'branch',
    insertOwn: async (tx, tenant) => pickId(tx, await insertVisitFor(tx, tenant)),
    readById: async (tx, id) => (await tx.select().from(table).where(eq(table.id, id)))[0] ?? null,
    updateById: async (tx, id) =>
      (
        await tx
          .update(table)
          .set({ updatedBy: home().user.id })
          .where(eq(table.id, id))
          .returning({ id: table.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await insertVisitFor(tx, victim);
    },
  };
}

defineTenantIsolation(
  isolationSubject(gateVisit, 'gate_visit', (_tx, gateVisitId) => Promise.resolve(gateVisitId)),
);
defineTenantIsolation(
  isolationSubject(
    gateVisitExpectedReceipt,
    'gate_visit_expected_receipt',
    async (tx, gateVisitId) => {
      const [link] = await tx
        .select({ id: gateVisitExpectedReceipt.id })
        .from(gateVisitExpectedReceipt)
        .where(eq(gateVisitExpectedReceipt.gateVisitId, gateVisitId));
      if (!link) {
        throw new Error(`visit ${gateVisitId} has no link`);
      }
      return link.id;
    },
  ),
);

// #724 TC4: two-tenant isolation
defineTenantIsolation(
  isolationSubject(gateVisitCheck, 'gate_visit_check', async (tx, gateVisitId) => {
    const [row] = await tx
      .select({ id: gateVisitCheck.id })
      .from(gateVisitCheck)
      .where(eq(gateVisitCheck.gateVisitId, gateVisitId));
    if (!row) {
      throw new Error(`visit ${gateVisitId} has no check`);
    }
    return row.id;
  }),
);
// #724 TC4: two-tenant isolation
defineTenantIsolation(
  isolationSubject(gateVisitPhoto, 'gate_visit_photo', async (tx, gateVisitId) => {
    const [row] = await tx
      .select({ id: gateVisitPhoto.id })
      .from(gateVisitPhoto)
      .where(eq(gateVisitPhoto.gateVisitId, gateVisitId));
    if (!row) {
      throw new Error(`visit ${gateVisitId} has no photo`);
    }
    return row.id;
  }),
);

describe('gate tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const at = () => ({ branchId: home().branch.id, gateInAt: new Date() });

  it('#116 TC5 lets an expected receipt be on one visit that has not left, and again after it left', async () => {
    const id = uuidv7();
    const first = await storeVisit(home().user, { ...at(), expectedReceiptIds: [id] });

    await expectPostgres('23505', () =>
      storeVisit(home().user, { ...at(), expectedReceiptIds: [id] }),
    );
    await storeGateOut(home().user, first, new Date());
    await storeVisit(home().user, { ...at(), expectedReceiptIds: [id] });
  });

  it('#116 TC5 keeps the on-site rule within a tenant only', async () => {
    const id = uuidv7();
    const other = database.fixture.tenants[1];
    if (!other) {
      throw new Error('the fixture needs a second tenant');
    }
    await storeVisit(home().user, { ...at(), expectedReceiptIds: [id] });

    await storeVisit(other.users.corporate, {
      branchId: other.branches[0]?.id ?? '',
      gateInAt: new Date(),
      expectedReceiptIds: [id],
    });
  });

  it('#116 TC1 refuses a gate-out before the gate-in', async () => {
    const gateVisitId = await storeVisit(home().user, { ...at(), expectedReceiptIds: [uuidv7()] });

    await expectPostgres('23514', () =>
      asUser(database, home().user, (tx) =>
        tx
          .update(gateVisit)
          .set({ gateOutAt: new Date(0) })
          .where(eq(gateVisit.id, gateVisitId)),
      ),
    );
  });

  it('#702 TC1 only visits on site are indexed, by branch and newest gate-in first', async () => {
    const [onSiteIndex] = await database.app
      .select({ definition: indexCatalogue.definition })
      .from(indexCatalogue)
      .where(eq(indexCatalogue.name, 'gate_visit_on_site_idx'));

    expect(onSiteIndex?.definition).toBe(
      'CREATE INDEX gate_visit_on_site_idx ON gate.gate_visit USING btree ' +
        '(tenant_id, branch_id, gate_in_at DESC, id DESC) WHERE (gate_out_at IS NULL)',
    );
  });
});
