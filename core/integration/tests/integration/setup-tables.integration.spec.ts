import { eq, sql } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectHidden,
  expectPostgres,
  type SeededTenant,
} from '@loomtiq/testing';
import { connection, flow, intakeCursor, unitMapping } from '../../infra/schema';
import {
  branchOf,
  database,
  home,
  insertConnection,
  insertFlow,
  insertIntakeCursor,
  insertUnitMapping,
  savedAt,
} from './setup-fixture';

const readConnection = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(connection).where(eq(connection.id, id)))[0] ?? null;
const readFlow = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(flow).where(eq(flow.id, id)))[0] ?? null;
const readUnitMapping = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(unitMapping).where(eq(unitMapping.id, id)))[0] ?? null;
const readIntakeCursor = async (tx: AppDatabase, id: string) =>
  (await tx.select().from(intakeCursor).where(eq(intakeCursor.id, id)))[0] ?? null;

/** A value the column's type does not list, sent as it is so that the database has to refuse it. */
const unlisted = (value: string) => sql.param(value).getSQL();

type InsertRow = (tx: AppDatabase, tenant: SeededTenant) => Promise<string>;

const withConnection =
  (
    insertRow: (
      tx: AppDatabase,
      tenant: SeededTenant,
      row: { connectionId: string },
    ) => Promise<string>,
  ): InsertRow =>
  async (tx, tenant) =>
    insertRow(tx, tenant, { connectionId: await insertConnection(tx, tenant) });

// #491 TC4: two-tenant isolation
defineTenantIsolation({
  name: 'integration.connection',
  schema: 'integration',
  table: 'connection',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertConnection(tx, tenant),
  readById: readConnection,
  updateById: async (tx, id) =>
    (
      await tx
        .update(connection)
        .set({ state: 'paused' })
        .where(eq(connection.id, id))
        .returning({ id: connection.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertConnection(tx, victim);
  },
});

// #491 TC4: two-tenant isolation
defineTenantIsolation({
  name: 'integration.flow',
  schema: 'integration',
  table: 'flow',
  ownership: 'branch',
  insertOwn: withConnection(insertFlow),
  readById: readFlow,
  updateById: async (tx, id) =>
    (
      await tx
        .update(flow)
        .set({ state: 'on', switchedOnAt: savedAt })
        .where(eq(flow.id, id))
        .returning({ id: flow.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertFlow(tx, victim, { connectionId: uuidv7() });
  },
});

// #491 TC4: two-tenant isolation
defineTenantIsolation({
  name: 'integration.intake_cursor',
  schema: 'integration',
  table: 'intake_cursor',
  ownership: 'branch',
  insertOwn: withConnection(insertIntakeCursor),
  readById: readIntakeCursor,
  updateById: async (tx, id) =>
    (
      await tx
        .update(intakeCursor)
        .set({ readUpTo: new Date('2026-12-21T11:00:00Z') })
        .where(eq(intakeCursor.id, id))
        .returning({ id: intakeCursor.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertIntakeCursor(tx, victim, { connectionId: uuidv7() });
  },
});

// #491 TC4: two-tenant isolation
defineAppendOnlyTenantIsolation({
  name: 'integration.unit_mapping',
  schema: 'integration',
  table: 'unit_mapping',
  ownership: 'branch',
  insertOwn: withConnection(insertUnitMapping),
  readById: readUnitMapping,
  attemptUpdateById: (tx, id) =>
    tx.update(unitMapping).set({ decimals: 3 }).where(eq(unitMapping.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    await insertUnitMapping(tx, victim, { connectionId: uuidv7() });
  },
});

describe('integration setup tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const user = () => home().users.corporate;

  it('#491 TC2 reads a row of each table back as it was saved', async () => {
    const switchedOnAt = new Date('2026-12-21T09:30:00Z');
    const read = await asUser(database, user(), async (tx) => {
      const connectionId = await insertConnection(tx, home(), {
        settings: { folder: 'outbound', prefix: 'A "1"' },
        retryWaitsMinutes: [1, 1440],
        sendsInParallelMax: 3,
      });
      const row = { connectionId };
      return {
        connection: await readConnection(tx, connectionId),
        flow: await readFlow(
          tx,
          await insertFlow(tx, home(), { ...row, state: 'on', switchedOnAt }),
        ),
        unitMapping: await readUnitMapping(
          tx,
          await insertUnitMapping(tx, home(), { ...row, unitCode: 'KGM', decimals: 6 }),
        ),
        cursor: await readIntakeCursor(tx, await insertIntakeCursor(tx, home(), row)),
      };
    });

    expect(read.connection).toMatchObject({
      name: 'Connection A',
      adapterKey: 'adapter_a',
      sendsInParallelMax: 3,
      settings: { folder: 'outbound', prefix: 'A "1"' },
      sandbox: true,
      state: 'active',
      retryWaitsMinutes: [1, 1440],
      adapterTimeoutSeconds: 60,
      unitMappingsVersion: 0,
    });
    expect(read.flow).toMatchObject({ flowKey: 'goods_receipt', state: 'on', switchedOnAt });
    expect(read.unitMapping).toMatchObject({
      setVersion: 1,
      unitCode: 'KGM',
      externalUnitCode: 'PC',
      decimals: 6,
      savedAt,
      savedByName: 'Clerk A',
    });
    expect(read.cursor).toMatchObject({ readUpTo: savedAt });
  });

  const refusals: {
    name: string;
    constraint: string;
    run: (tx: AppDatabase) => Promise<unknown>;
  }[] = [
    {
      name: 'a second connection in the same branch',
      constraint: 'connection_tenant_branch_uk',
      run: async (tx) => {
        await insertConnection(tx, home());
        return insertConnection(tx, home(), { name: 'Connection B' });
      },
    },
    {
      name: 'a name another branch of the tenant already uses',
      constraint: 'connection_tenant_name_uk',
      run: async (tx) => {
        await insertConnection(tx, home());
        return insertConnection(tx, home(), { branchId: branchOf(home(), 1) });
      },
    },
    {
      name: 'a name of only spaces',
      constraint: 'connection_name_chk',
      run: (tx) => insertConnection(tx, home(), { name: '  ' }),
    },
    {
      name: 'eleven sends in parallel',
      constraint: 'connection_sends_in_parallel_max_chk',
      run: (tx) => insertConnection(tx, home(), { sendsInParallelMax: 11 }),
    },
    {
      name: 'six retry waits',
      constraint: 'connection_retry_waits_count_chk',
      run: (tx) => insertConnection(tx, home(), { retryWaitsMinutes: [1, 2, 3, 4, 5, 6] }),
    },
    {
      name: 'no retry waits',
      constraint: 'connection_retry_waits_count_chk',
      run: (tx) => insertConnection(tx, home(), { retryWaitsMinutes: [] }),
    },
    {
      name: 'a retry wait of 0 minutes',
      constraint: 'connection_retry_waits_minutes_chk',
      run: (tx) => insertConnection(tx, home(), { retryWaitsMinutes: [1, 0] }),
    },
    {
      name: 'a retry wait of more than a day',
      constraint: 'connection_retry_waits_minutes_chk',
      run: (tx) => insertConnection(tx, home(), { retryWaitsMinutes: [1441] }),
    },
    {
      name: 'a time limit of 4 seconds',
      constraint: 'connection_adapter_timeout_seconds_chk',
      run: (tx) => insertConnection(tx, home(), { adapterTimeoutSeconds: 4 }),
    },
    {
      name: 'a flow that is on without the instant it was switched on',
      constraint: 'flow_switched_on_chk',
      run: async (tx) =>
        insertFlow(tx, home(), { connectionId: await insertConnection(tx, home()), state: 'on' }),
    },
    {
      name: 'the same flow twice on one connection',
      constraint: 'flow_connection_key_uk',
      run: async (tx) => {
        const connectionId = await insertConnection(tx, home());
        await insertFlow(tx, home(), { connectionId });
        return insertFlow(tx, home(), { connectionId });
      },
    },
    {
      name: 'a flow for a connection of another branch',
      constraint: 'flow_connection_fk',
      run: async (tx) =>
        insertFlow(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          branchId: branchOf(home(), 1),
        }),
    },
    {
      name: '7 decimals',
      constraint: 'unit_mapping_decimals_chk',
      run: async (tx) =>
        insertUnitMapping(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          decimals: 7,
        }),
    },
    {
      name: 'an external unit code of 21 characters',
      constraint: 'unit_mapping_external_unit_code_chk',
      run: async (tx) =>
        insertUnitMapping(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          externalUnitCode: 'P'.repeat(21),
        }),
    },
    {
      name: 'the same unit twice in one version of the set',
      constraint: 'unit_mapping_version_unit_uk',
      run: async (tx) => {
        const connectionId = await insertConnection(tx, home());
        await insertUnitMapping(tx, home(), { connectionId });
        return insertUnitMapping(tx, home(), { connectionId });
      },
    },
    {
      name: 'a second intake cursor for one connection',
      constraint: 'intake_cursor_connection_uk',
      run: async (tx) => {
        const connectionId = await insertConnection(tx, home());
        await insertIntakeCursor(tx, home(), { connectionId });
        return insertIntakeCursor(tx, home(), { connectionId });
      },
    },
    {
      name: 'an adapter key with a space',
      constraint: 'connection_adapter_key_chk',
      run: (tx) => insertConnection(tx, home(), { adapterKey: 'adapter a' }),
    },
    {
      name: 'the connection state `closed`',
      constraint: 'connection_state_chk',
      run: (tx) => insertConnection(tx, home(), { state: unlisted('closed') }),
    },
    {
      name: 'a mapping version below 0',
      constraint: 'connection_unit_mappings_version_chk',
      run: (tx) => insertConnection(tx, home(), { unitMappingsVersion: -1 }),
    },
    {
      name: 'the flow key `ship`',
      constraint: 'flow_key_chk',
      run: async (tx) =>
        insertFlow(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          flowKey: unlisted('ship'),
        }),
    },
    {
      name: 'the flow state `closed`',
      constraint: 'flow_state_chk',
      run: async (tx) =>
        insertFlow(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          state: unlisted('closed'),
          switchedOnAt: savedAt,
        }),
    },
    {
      name: 'version 0 of a set',
      constraint: 'unit_mapping_set_version_chk',
      run: async (tx) =>
        insertUnitMapping(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          setVersion: 0,
        }),
    },
    {
      name: 'a unit code that ends in a space',
      constraint: 'unit_mapping_unit_code_chk',
      run: async (tx) =>
        insertUnitMapping(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          unitCode: 'KGM ',
        }),
    },
    {
      name: 'a unit mapping for a connection of another branch',
      constraint: 'unit_mapping_connection_fk',
      run: async (tx) =>
        insertUnitMapping(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          branchId: branchOf(home(), 1),
        }),
    },
    {
      name: 'an intake cursor for a connection of another branch',
      constraint: 'intake_cursor_connection_fk',
      run: async (tx) =>
        insertIntakeCursor(tx, home(), {
          connectionId: await insertConnection(tx, home()),
          branchId: branchOf(home(), 1),
        }),
    },
  ];

  it.each(refusals)('#491 TC3 refuses $name', async ({ constraint, run }) => {
    await expect(asUser(database, user(), run)).rejects.toMatchObject({
      cause: expect.objectContaining({ constraint }),
    });
  });

  it('#491 TC4 hides the rows of another branch from a branch user and refuses theirs', async () => {
    const branchUser = home().users.branch[0];
    if (!branchUser) {
      throw new Error('the fixture needs a branch user');
    }
    const inOtherBranch = { branchId: branchOf(home(), 1) };
    const ids = await asUser(database, user(), async (tx) => {
      const connectionId = await insertConnection(tx, home(), inOtherBranch);
      const row = { ...inOtherBranch, connectionId };
      return {
        connection: connectionId,
        flow: await insertFlow(tx, home(), row),
        unitMapping: await insertUnitMapping(tx, home(), row),
        cursor: await insertIntakeCursor(tx, home(), row),
      };
    });

    await expectHidden(database, branchUser, (tx) => readConnection(tx, ids.connection));
    await expectHidden(database, branchUser, (tx) => readFlow(tx, ids.flow));
    await expectHidden(database, branchUser, (tx) => readUnitMapping(tx, ids.unitMapping));
    await expectHidden(database, branchUser, (tx) => readIntakeCursor(tx, ids.cursor));

    const row = { ...inOtherBranch, connectionId: ids.connection };
    const inserts: ((tx: AppDatabase) => Promise<string>)[] = [
      (tx) => insertConnection(tx, home(), inOtherBranch),
      (tx) => insertFlow(tx, home(), row),
      (tx) => insertUnitMapping(tx, home(), row),
      (tx) => insertIntakeCursor(tx, home(), row),
    ];
    for (const insertRow of inserts) {
      await expectPostgres('42501', () => asUser(database, branchUser, insertRow));
    }
  });

  it('#491 TC5 refuses an update or a delete of a unit mapping', async () => {
    const mappingId = await asUser(database, user(), (tx) =>
      withConnection(insertUnitMapping)(tx, home()),
    );

    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) =>
        tx.update(unitMapping).set({ decimals: 3 }).where(eq(unitMapping.id, mappingId)),
      ),
    );
    await expectPostgres('42501', () =>
      asUser(database, user(), (tx) => tx.delete(unitMapping).where(eq(unitMapping.id, mappingId))),
    );
  });
});
