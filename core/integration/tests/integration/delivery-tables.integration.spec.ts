import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectHidden,
  expectPostgres,
  type SeededTenant,
} from '@loomtiq/testing';
import { delivery, deliveryAttempt, run } from '../../infra/delivery-schema';
import {
  externalReference,
  finishedAt,
  insertAttempt,
  insertDelivery,
  insertRun,
  leaseUntil,
  startedAt,
  type NewAttempt,
  type NewDelivery,
  type NewRun,
} from './delivery-fixture';
import { transferRecord } from '../transfer-record';
import { branchOf, database, home, insertConnection, unlisted } from './setup-fixture';

const readRun = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(run).where(eq(run.id, id)))[0] ?? null;
const readDelivery = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(delivery).where(eq(delivery.id, id)))[0] ?? null;
const readAttempt = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(deliveryAttempt).where(eq(deliveryAttempt.id, id)))[0] ?? null;

/** An attempt with the connection, run and delivery it needs. */
async function insertWholeAttempt(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewAttempt = {},
): Promise<string> {
  const connectionId = await insertConnection(tx, tenant);
  const runId = await insertRun(tx, tenant, { connectionId });
  const deliveryId = await insertDelivery(tx, tenant, { connectionId });
  return insertAttempt(tx, tenant, { ...overrides, runId, deliveryId });
}

// #491 TC4: two-tenant isolation
defineTenantIsolation({
  name: 'integration.run',
  schema: 'integration',
  table: 'run',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    insertRun(tx, tenant, { connectionId: await insertConnection(tx, tenant) }),
  readById: readRun,
  updateById: async (tx, id) =>
    (await tx.update(run).set({ read: 3 }).where(eq(run.id, id)).returning({ id: run.id })).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertRun(tx, victim, { connectionId: uuidv7() });
  },
});

// #491 TC4: two-tenant isolation
defineTenantIsolation({
  name: 'integration.delivery',
  schema: 'integration',
  table: 'delivery',
  ownership: 'branch',
  insertOwn: async (tx, tenant) =>
    insertDelivery(tx, tenant, { connectionId: await insertConnection(tx, tenant) }),
  readById: readDelivery,
  updateById: async (tx, id) =>
    (
      await tx
        .update(delivery)
        .set({ attemptCount: 1 })
        .where(eq(delivery.id, id))
        .returning({ id: delivery.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertDelivery(tx, victim, { connectionId: uuidv7() });
  },
});

// #491 TC4: two-tenant isolation
defineAppendOnlyTenantIsolation({
  name: 'integration.delivery_attempt',
  schema: 'integration',
  table: 'delivery_attempt',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertWholeAttempt(tx, tenant),
  readById: readAttempt,
  attemptUpdateById: (tx, id) =>
    tx.update(deliveryAttempt).set({ message: 'Changed' }).where(eq(deliveryAttempt.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertAttempt(tx, victim, { runId: uuidv7(), deliveryId: uuidv7() });
  },
});

const closedBy = { closedById: uuidv7(), closedByName: 'Clerk A' };

describe('integration delivery tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const user = () => home().users.corporate;
  const refusedBy = (constraint: string) => ({ cause: expect.objectContaining({ constraint }) });

  it('#491 TC2 reads a run, a delivery and an attempt back as they were saved', async () => {
    const record = transferRecord();
    const read = await asUser(database, user(), async (tx) => {
      const connectionId = await insertConnection(tx, home());
      const runId = await insertRun(tx, home(), { connectionId, read: 4, sent: 2, notRouted: 1 });
      const deliveryId = await insertDelivery(tx, home(), {
        ...externalReference,
        connectionId,
        flowKey: 'transfer',
        status: 'delivered',
        documentCode: 'TRF-00001',
        record,
        attemptCount: 1,
      });
      return {
        run: await readRun(tx, runId),
        delivery: await readDelivery(tx, deliveryId),
        attempt: await readAttempt(
          tx,
          await insertAttempt(tx, home(), { runId, deliveryId, payload: record }),
        ),
      };
    });

    expect(read.run).toMatchObject({
      kind: 'send',
      startedAt,
      finishedAt: null,
      leaseUntil,
      read: 4,
      sent: 2,
      failed: 0,
      notRouted: 1,
    });
    expect(read.delivery).toMatchObject({
      ...externalReference,
      flowKey: 'transfer',
      sourceEventName: 'inventory.stock_moved.v1',
      documentCode: 'TRF-00001',
      businessDate: '2026-12-21',
      status: 'delivered',
      dataTries: 0,
      transientFailures: 0,
      attemptCount: 1,
    });
    expect(read.delivery?.record).toEqual(record);
    expect(read.attempt).toMatchObject({
      attemptNumber: 1,
      trigger: 'first_try',
      startedAt,
      finishedAt,
      outcome: 'delivered',
      errorClass: null,
      sandbox: false,
    });
    expect(read.attempt?.payload).toEqual(record);
  });

  const accepted: { name: string; row: NewDelivery }[] = [
    {
      name: '`sending`, with its target and mapping version before any answer',
      row: { status: 'sending', leaseUntil, sandbox: false, unitMappingsVersion: 3 },
    },
    {
      name: '`waiting`, with a part of the lines already taken',
      row: {
        ...externalReference,
        status: 'waiting',
        errorClass: 'system_down',
        nextAttemptAt: leaseUntil,
        transientFailures: 1,
      },
    },
    {
      name: '`held` after an unknown outcome',
      row: { status: 'held', errorClass: 'unknown_outcome', errorMessage: 'No answer.' },
    },
    {
      name: '`error` before a record could be built',
      row: { status: 'error', errorClass: 'data' },
    },
    {
      name: '`ignored` by a person',
      row: { ...closedBy, status: 'ignored', closeReason: 'Test.' },
    },
    { name: '`skipped`', row: { status: 'skipped' } },
    {
      name: '`marked_posted` without a mapping version',
      row: {
        ...externalReference,
        ...closedBy,
        status: 'marked_posted',
        externalLines: [],
        unitMappingsVersion: null,
      },
    },
  ];

  it.each(accepted)('#491 TC2 keeps a delivery that is $name', async ({ row }) => {
    const saved = await asUser(database, user(), async (tx) => {
      const connectionId = await insertConnection(tx, home());
      return readDelivery(tx, await insertDelivery(tx, home(), { ...row, connectionId }));
    });
    expect(saved).toMatchObject(row);
  });

  const deliveryRefusals: { name: string; constraint: string; row: NewDelivery }[] = [
    {
      name: 'the status `lost`',
      constraint: 'delivery_status_chk',
      row: { status: unlisted('lost') },
    },
    {
      name: 'the flow key `ship`',
      constraint: 'delivery_flow_key_chk',
      row: { flowKey: unlisted('ship') },
    },
    {
      name: 'an event inventory does not write',
      constraint: 'delivery_event_name_chk',
      row: { sourceEventName: 'inventory.stock_counted.v1' },
    },
    { name: 'a count below 0', constraint: 'delivery_counts_chk', row: { dataTries: -1 } },
    {
      name: '`waiting` without the time of the next try',
      constraint: 'delivery_next_attempt_chk',
      row: { status: 'waiting', errorClass: 'system_down' },
    },
    {
      name: '`queued` with the time of a next try',
      constraint: 'delivery_next_attempt_chk',
      row: { nextAttemptAt: startedAt },
    },
    {
      name: '`sending` without a lease',
      constraint: 'delivery_lease_chk',
      row: { status: 'sending', sandbox: false, unitMappingsVersion: 0 },
    },
    {
      name: 'the error class `other`',
      constraint: 'delivery_error_class_chk',
      row: { errorClass: unlisted('other') },
    },
    {
      name: 'an error message of 1,001 characters',
      constraint: 'delivery_error_message_chk',
      row: { errorMessage: 'E'.repeat(1001) },
    },
    {
      name: 'an external system without its lines',
      constraint: 'delivery_external_reference_chk',
      row: { externalSystem: 'adapter_a', sandbox: false },
    },
    {
      name: 'a document number without its system',
      constraint: 'delivery_external_document_chk',
      row: { externalDocumentNumber: '5000000001' },
    },
    {
      name: '`delivered` without an external reference',
      constraint: 'delivery_delivered_chk',
      row: { status: 'delivered' },
    },
    {
      name: '`marked_posted` without the document number',
      constraint: 'delivery_marked_posted_chk',
      row: {
        ...externalReference,
        ...closedBy,
        status: 'marked_posted',
        externalDocumentNumber: null,
        unitMappingsVersion: null,
      },
    },
    {
      name: '`marked_posted` with the mapping version of an earlier send',
      constraint: 'delivery_marked_posted_chk',
      row: { ...externalReference, ...closedBy, status: 'marked_posted' },
    },
    {
      name: '`marked_posted` in the sandbox',
      constraint: 'delivery_marked_posted_chk',
      row: {
        ...externalReference,
        ...closedBy,
        status: 'marked_posted',
        unitMappingsVersion: null,
        sandbox: true,
      },
    },
    {
      name: '`marked_posted` without the person',
      constraint: 'delivery_closed_by_chk',
      row: { ...externalReference, status: 'marked_posted', unitMappingsVersion: null },
    },
    {
      name: '`queued` with a person who closed it',
      constraint: 'delivery_closed_by_chk',
      row: { ...closedBy },
    },
    {
      name: '`ignored` without a reason',
      constraint: 'delivery_close_reason_chk',
      row: { ...closedBy, status: 'ignored' },
    },
    {
      name: 'a reason of only spaces',
      constraint: 'delivery_close_reason_length_chk',
      row: { ...closedBy, status: 'ignored', closeReason: '  ' },
    },
    {
      name: '`sending` without the mapping version it uses',
      constraint: 'delivery_claim_chk',
      row: { status: 'sending', leaseUntil, sandbox: false },
    },
    {
      name: '`error` without an error class',
      constraint: 'delivery_stopped_chk',
      row: { status: 'error' },
    },
    {
      name: 'an external system without saying whether it was the sandbox',
      constraint: 'delivery_external_reference_chk',
      row: { ...externalReference, sandbox: null },
    },
    {
      name: '`delivered` without the mapping version',
      constraint: 'delivery_delivered_chk',
      row: { ...externalReference, status: 'delivered', unitMappingsVersion: null },
    },
  ];

  it.each(deliveryRefusals)(
    '#491 TC3 refuses a delivery with $name',
    async ({ constraint, row }) => {
      const insertion = asUser(database, user(), async (tx) =>
        insertDelivery(tx, home(), { ...row, connectionId: await insertConnection(tx, home()) }),
      );
      await expect(insertion).rejects.toMatchObject(refusedBy(constraint));
    },
  );

  const runRefusals: { name: string; constraint: string; row: NewRun }[] = [
    { name: 'the kind `import`', constraint: 'run_kind_chk', row: { kind: unlisted('import') } },
    { name: 'an open run without a lease', constraint: 'run_lease_chk', row: { leaseUntil: null } },
    {
      name: 'a finished run that still has a lease',
      constraint: 'run_lease_chk',
      row: { finishedAt },
    },
    {
      name: 'a run that finished before it started',
      constraint: 'run_finished_chk',
      row: { finishedAt: new Date('2026-12-21T09:59:59Z'), leaseUntil: null },
    },
    { name: 'a count below 0', constraint: 'run_counts_chk', row: { failed: -1 } },
  ];

  it.each(runRefusals)('#491 TC3 refuses $name in a run', async ({ constraint, row }) => {
    const insertion = asUser(database, user(), async (tx) =>
      insertRun(tx, home(), { ...row, connectionId: await insertConnection(tx, home()) }),
    );
    await expect(insertion).rejects.toMatchObject(refusedBy(constraint));
  });

  const attemptRefusals: { name: string; constraint: string; row: NewAttempt }[] = [
    {
      name: 'attempt number 0',
      constraint: 'delivery_attempt_number_chk',
      row: { attemptNumber: 0 },
    },
    {
      name: 'the trigger `person`',
      constraint: 'delivery_attempt_trigger_chk',
      row: { trigger: unlisted('person') },
    },
    {
      name: 'the outcome `lost`',
      constraint: 'delivery_attempt_outcome_chk',
      row: { outcome: unlisted('lost') },
    },
    {
      name: 'the error class `other`',
      constraint: 'delivery_attempt_error_class_chk',
      row: { outcome: 'failed', errorClass: unlisted('other') },
    },
    {
      name: 'a failed attempt without an error class',
      constraint: 'delivery_attempt_failed_chk',
      row: { outcome: 'failed' },
    },
    {
      name: 'a delivered attempt with an error class',
      constraint: 'delivery_attempt_failed_chk',
      row: { errorClass: 'data' },
    },
    {
      name: 'an attempt that finished before it started',
      constraint: 'delivery_attempt_finished_chk',
      row: { finishedAt: new Date('2026-12-21T09:59:59Z') },
    },
    { name: 'an empty message', constraint: 'delivery_attempt_message_chk', row: { message: '' } },
    {
      name: 'a delivered attempt without what was sent',
      constraint: 'delivery_attempt_payload_chk',
      row: { payload: null },
    },
  ];

  it.each(attemptRefusals)('#491 TC3 refuses $name in an attempt', async ({ constraint, row }) => {
    const insertion = asUser(database, user(), (tx) => insertWholeAttempt(tx, home(), row));
    await expect(insertion).rejects.toMatchObject(refusedBy(constraint));
  });

  it('#491 TC3 refuses a second delivery of one event on one flow', async () => {
    const sourceEventId = uuidv7();
    const connectionId = await asUser(database, user(), async (tx) => {
      const id = await insertConnection(tx, home());
      await insertDelivery(tx, home(), { connectionId: id, sourceEventId });
      await insertDelivery(tx, home(), { connectionId: id, sourceEventId, flowKey: 'transfer' });
      return id;
    });
    const secondDelivery = asUser(database, user(), (tx) =>
      insertDelivery(tx, home(), { connectionId, sourceEventId }),
    );
    await expect(secondDelivery).rejects.toMatchObject(refusedBy('delivery_event_uk'));
  });

  it('#491 TC3 refuses the same attempt number twice for one delivery', async () => {
    const attempt = await asUser(database, user(), async (tx) => {
      const connectionId = await insertConnection(tx, home());
      const runId = await insertRun(tx, home(), { connectionId });
      const deliveryId = await insertDelivery(tx, home(), { connectionId });
      await insertAttempt(tx, home(), { runId, deliveryId });
      return { runId, deliveryId };
    });
    const repeated = asUser(database, user(), (tx) => insertAttempt(tx, home(), attempt));
    await expect(repeated).rejects.toMatchObject(refusedBy('delivery_attempt_number_uk'));
  });

  it('#491 refuses a second open run of a connection, and takes finished ones beside it', async () => {
    const connectionId = await asUser(database, user(), async (tx) => {
      const id = await insertConnection(tx, home());
      await insertRun(tx, home(), { connectionId: id });
      const finished = { connectionId: id, finishedAt, leaseUntil: null };
      await insertRun(tx, home(), { ...finished, kind: 'stock_check' });
      await insertRun(tx, home(), finished);
      return id;
    });
    const secondOpenRun = asUser(database, user(), (tx) =>
      insertRun(tx, home(), { connectionId, kind: 'stock_check' }),
    );
    await expect(secondOpenRun).rejects.toMatchObject(refusedBy('run_open_connection_uidx'));
  });

  type BranchRows = { connectionId: string; runId: string; deliveryId: string };

  /** A connection, a run and a delivery in one branch of the tenant. */
  async function insertBranchRows(tx: AppDatabase, branchPosition: number): Promise<BranchRows> {
    const branch = { branchId: branchOf(home(), branchPosition) };
    const connectionId = await insertConnection(tx, home(), {
      ...branch,
      name: `Connection ${branchPosition}`,
    });
    return {
      connectionId,
      runId: await insertRun(tx, home(), { ...branch, connectionId }),
      deliveryId: await insertDelivery(tx, home(), { ...branch, connectionId }),
    };
  }

  const crossings: {
    name: string;
    constraint: string;
    insertRow: (tx: AppDatabase, own: BranchRows, other: BranchRows) => Promise<string>;
  }[] = [
    {
      name: 'a run for a connection',
      constraint: 'run_connection_fk',
      insertRow: (tx, _own, { connectionId }) =>
        insertRun(tx, home(), { connectionId, finishedAt, leaseUntil: null }),
    },
    {
      name: 'a delivery for a connection',
      constraint: 'delivery_connection_fk',
      insertRow: (tx, _own, { connectionId }) => insertDelivery(tx, home(), { connectionId }),
    },
    {
      name: 'an attempt for a delivery',
      constraint: 'delivery_attempt_delivery_fk',
      insertRow: (tx, { runId }, { deliveryId }) =>
        insertAttempt(tx, home(), { runId, deliveryId }),
    },
    {
      name: 'an attempt for a run',
      constraint: 'delivery_attempt_run_fk',
      insertRow: (tx, { deliveryId }, { runId }) =>
        insertAttempt(tx, home(), { runId, deliveryId }),
    },
  ];

  it.each(crossings)(
    '#491 TC3 refuses $name of another branch',
    async ({ constraint, insertRow }) => {
      const insertion = asUser(database, user(), async (tx) =>
        insertRow(tx, await insertBranchRows(tx, 0), await insertBranchRows(tx, 1)),
      );
      await expect(insertion).rejects.toMatchObject(refusedBy(constraint));
    },
  );

  it('#491 TC4 hides the rows of another branch from a branch user and refuses theirs', async () => {
    const branchUser = home().users.branch[0];
    if (!branchUser) {
      throw new Error('the fixture needs a branch user');
    }
    const otherBranch = { branchId: branchOf(home(), 1) };
    const { connectionId, runId, deliveryId, attemptId } = await asUser(
      database,
      user(),
      async (tx) => {
        const id = await insertConnection(tx, home(), otherBranch);
        const row = { ...otherBranch, connectionId: id };
        const parents = {
          runId: await insertRun(tx, home(), row),
          deliveryId: await insertDelivery(tx, home(), row),
        };
        const attempt = await insertAttempt(tx, home(), { ...otherBranch, ...parents });
        return { connectionId: id, ...parents, attemptId: attempt };
      },
    );

    await expectHidden(database, branchUser, (tx) => readRun(tx, runId));
    await expectHidden(database, branchUser, (tx) => readDelivery(tx, deliveryId));
    await expectHidden(database, branchUser, (tx) => readAttempt(tx, attemptId));

    const inserts: ((tx: AppDatabase) => Promise<string>)[] = [
      (tx) => insertRun(tx, home(), { ...otherBranch, connectionId }),
      (tx) => insertDelivery(tx, home(), { ...otherBranch, connectionId }),
      (tx) => insertAttempt(tx, home(), { ...otherBranch, runId, deliveryId, attemptNumber: 2 }),
    ];
    for (const insertRow of inserts) {
      await expectPostgres('42501', () => asUser(database, branchUser, insertRow));
    }
  });

  const attemptsWithoutPayload: { name: string; row: NewAttempt }[] = [
    { name: 'found by its reference', row: { outcome: 'found_by_reference', payload: null } },
    {
      name: 'refused before it was sent',
      row: { outcome: 'failed', errorClass: 'data', payload: null },
    },
  ];

  it.each(attemptsWithoutPayload)(
    '#491 TC2 keeps an attempt without a payload for a document $name',
    async ({ row }) => {
      const saved = await asUser(database, user(), async (tx) =>
        readAttempt(tx, await insertWholeAttempt(tx, home(), row)),
      );
      expect(saved).toMatchObject(row);
    },
  );

  it('#491 TC5 refuses an update or a delete of an attempt', async () => {
    const attemptId = await asUser(database, user(), (tx) => insertWholeAttempt(tx, home()));
    const ownAttempt = eq(deliveryAttempt.id, attemptId);

    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) =>
        tx.update(deliveryAttempt).set({ message: 'Changed' }).where(ownAttempt),
      ),
    );
    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) => tx.delete(deliveryAttempt).where(ownAttempt)),
    );
  });
});
