import { eq } from 'drizzle-orm';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectPostgres,
} from '@loomtiq/testing';
import { printer, printJob, printJobLabel, printJobOutcome } from '../../infra/schema';
import {
  branchOf,
  database,
  home,
  insertJob,
  insertLabel,
  insertOutcome,
  insertPrinter,
} from './labelling-fixture';

// PRT-04 TC1: two-tenant isolation
defineTenantIsolation({
  name: 'labelling.printer',
  schema: 'labelling',
  table: 'printer',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertPrinter(tx, tenant),
  readById: async (tx, id) =>
    (await tx.select().from(printer).where(eq(printer.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(printer)
        .set({ updatedBy: home().users.corporate.id })
        .where(eq(printer.id, id))
        .returning({ id: printer.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertPrinter(tx, victim);
  },
});

// PRT-04 TC1 and TC2: two-tenant isolation and no update of a log table
defineAppendOnlyTenantIsolation({
  name: 'labelling.print_job',
  schema: 'labelling',
  table: 'print_job',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertJob(tx, tenant),
  readById: async (tx, id) =>
    (await tx.select().from(printJob).where(eq(printJob.id, id)))[0] ?? null,
  attemptUpdateById: (tx, id) => tx.update(printJob).set({ copies: 2 }).where(eq(printJob.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertJob(tx, victim);
  },
});

// PRT-04 TC1 and TC2: two-tenant isolation and no update of a log table
defineAppendOnlyTenantIsolation({
  name: 'labelling.print_job_label',
  schema: 'labelling',
  table: 'print_job_label',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => insertLabel(tx, tenant, { jobId: await insertJob(tx, tenant) }),
  readById: async (tx, id) =>
    (await tx.select().from(printJobLabel).where(eq(printJobLabel.id, id)))[0] ?? null,
  attemptUpdateById: (tx, id) =>
    tx.update(printJobLabel).set({ subjectCode: 'HU0002' }).where(eq(printJobLabel.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertLabel(tx, victim, { jobId: await insertJob(tx, victim) });
  },
});

// PRT-04 TC1 and TC2: two-tenant isolation and no update of a log table
defineAppendOnlyTenantIsolation({
  name: 'labelling.print_job_outcome',
  schema: 'labelling',
  table: 'print_job_outcome',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => insertOutcome(tx, tenant, await insertJob(tx, tenant)),
  readById: async (tx, id) =>
    (await tx.select().from(printJobOutcome).where(eq(printJobOutcome.id, id)))[0] ?? null,
  attemptUpdateById: (tx, id) =>
    tx.update(printJobOutcome).set({ outcome: 'failed' }).where(eq(printJobOutcome.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertOutcome(tx, victim, await insertJob(tx, victim));
  },
});

describe('labelling tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const user = () => home().users.corporate;

  it('PRT-04 TC2 refuses a delete on each of the three log tables', async () => {
    const { jobId, labelId, outcomeId } = await asUser(database, user(), async (tx) => {
      const id = await insertJob(tx, home());
      return {
        jobId: id,
        labelId: await insertLabel(tx, home(), { jobId: id }),
        outcomeId: await insertOutcome(tx, home(), id),
      };
    });

    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) =>
        tx.delete(printJobOutcome).where(eq(printJobOutcome.id, outcomeId)),
      ),
    );
    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) =>
        tx.delete(printJobLabel).where(eq(printJobLabel.id, labelId)),
      ),
    );
    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) => tx.delete(printJob).where(eq(printJob.id, jobId))),
    );
  });

  it('PRT-04 TC3 refuses a second printer with the same name in one branch, ignoring case', async () => {
    await asUser(database, user(), (tx) => insertPrinter(tx, home(), { name: 'Dock Printer' }));

    await expectPostgres('23505', () =>
      asUser(database, user(), (tx) => insertPrinter(tx, home(), { name: 'DOCK printer' })),
    );
  });

  it('PRT-04 TC3 allows the same printer name in another branch of the tenant', async () => {
    const otherBranch = home().branches.find((branch) => branch.id !== branchOf(home()));
    if (!otherBranch) {
      throw new Error('the fixture needs a tenant with two branches');
    }

    await asUser(database, user(), async (tx) => {
      await insertPrinter(tx, home(), { name: 'Dock Printer' });
      await insertPrinter(tx, home(), { name: 'dock printer', branchId: otherBranch.id });
    });
  });

  it('PRT-04 TC3 refuses a retried command id on a second print job', async () => {
    const commandId = '0190a0a0-0000-7000-8000-000000000001';
    await asUser(database, user(), (tx) => insertJob(tx, home(), { commandId }));

    await expectPostgres('23505', () =>
      asUser(database, user(), (tx) => insertJob(tx, home(), { commandId })),
    );
  });

  const refusedRows: {
    name: string;
    run: (tx: Parameters<typeof insertPrinter>[0]) => Promise<unknown>;
  }[] = [
    {
      name: 'a printer resolution of 100 dpi',
      run: (tx) => insertPrinter(tx, home(), { dpi: 100 }),
    },
    {
      name: 'a printer address that is a host name',
      run: (tx) => insertPrinter(tx, home(), { host: 'printer.local' }),
    },
    { name: 'a print job of 0 copies', run: (tx) => insertJob(tx, home(), { copies: 0 }) },
    {
      name: 'a print job of an unknown kind',
      run: (tx) => insertJob(tx, home(), { kind: 'poster' }),
    },
    {
      name: 'a reprint with no reason',
      run: async (tx) => insertJob(tx, home(), { reprintOfJobId: await insertJob(tx, home()) }),
    },
    {
      name: 'a reason on a first print',
      run: (tx) => insertJob(tx, home(), { reasonCode: 'torn' }),
    },
    {
      name: 'a label of an unknown subject kind',
      run: async (tx) => {
        await insertLabel(tx, home(), {
          jobId: await insertJob(tx, home()),
          subjectKind: 'pallet_load',
        });
      },
    },
  ];

  it.each(refusedRows)('PRT-04 TC3 refuses $name', async ({ run }) => {
    await expectPostgres('23514', () => asUser(database, user(), run));
  });

  it('PRT-04 TC3 refuses a reprint of a job that does not exist', async () => {
    await expectPostgres('23503', () =>
      asUser(database, user(), (tx) =>
        insertJob(tx, home(), {
          reprintOfJobId: '0190a0a0-0000-7000-8000-000000000002',
          reasonCode: 'torn',
        }),
      ),
    );
  });

  it('PRT-04 TC3 stores a reprint that names its first print and a reason', async () => {
    const reprint = await asUser(database, user(), async (tx) => {
      const firstId = await insertJob(tx, home());
      const reprintId = await insertJob(tx, home(), {
        reprintOfJobId: firstId,
        reasonCode: 'label_torn',
      });
      return (await tx.select().from(printJob).where(eq(printJob.id, reprintId)))[0];
    });

    expect(reprint?.reasonCode).toBe('label_torn');
  });
});
