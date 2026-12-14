import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, createPool, migrate, uuidv7, type AppDatabase } from '@loomtiq/db';
import { countingDatabase, useTestDatabase } from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { auditEntry } from '../../infra/schema';
import {
  appendAudit,
  appendAudits,
  AuditModule,
  currentChangeSetId,
  denyAllHistoryAuthorizer,
  listRecordHistory,
  withAuditedTransaction,
  type AuditActor,
  type AuditChange,
} from '../../src';
import { AuditDatabaseService } from '../../src/api/audit.module';
import { AUDIT_HOST_DATABASE } from '../../src/api/tokens';
import { AuditInputError, AuditSessionError } from '../../src/domain/errors';
import {
  countEntries,
  jsonNullFlags,
  tablePrivileges,
  tryAppMutation,
  tryOwnerMutation,
} from '../probes.sql-escape';

const database = useTestDatabase();
const migrationsFolder = join(dirname(fileURLToPath(import.meta.url)), '../../infra/migrations');

function verified(tenantId: string): VerifiedAuthContext {
  return { tenantId, userId: uuidv7(), assignment: { level: 'corporate' } };
}

function scope(branchIds: readonly string[] = []): ScopeResolver {
  return { resolve: () => Promise.resolve({ branchIds, companyIds: [] }) };
}

describe('audit trail', () => {
  const modules = [
    {
      moduleName: 'audit',
      schema: 'audit',
      migrationsFolder,
      appendOnlyTables: ['audit_entry'] as const,
    },
  ];
  const tenantA = uuidv7();
  const tenantB = uuidv7();
  const branchA = uuidv7();
  const branchB = uuidv7();
  const anyBranch = scope();
  const visibleBranches = [branchA];
  const branchAOnly = scope(visibleBranches);
  const actor: AuditActor = { type: 'integrator', id: uuidv7(), label: 'ERP integration' };

  beforeEach(async () => {
    await database.reset();
  });

  it.each([
    ['system', 'Exit consumer'],
    ['operator', 'platform operations: A. Rao'],
  ] as const)('records a %s actor', async (type, label) => {
    const entityId = uuidv7();
    await withAuditedTransaction(
      database.app,
      verified(tenantA),
      anyBranch,
      { type, id: uuidv7(), label },
      async (tx) => {
        await appendAudit(tx, {
          module: 'access',
          entity: 'app_user',
          entityId,
          action: 'update',
          branchId: null,
          fields: [{ field: 'active', before: true, after: false }],
        });
      },
    );
    const rows = await withScopedTransaction(database.app, verified(tenantA), anyBranch, (tx) =>
      tx.select().from(auditEntry),
    );
    expect(rows.map((row) => [row.actorType, row.actorLabel])).toEqual([[type, label]]);
  });

  it('writes field rows in the caller transaction and rolls them back with it', async () => {
    const before = await countEntries(database.adminUrl);
    await expect(
      withAuditedTransaction(database.app, verified(tenantA), anyBranch, actor, async (tx) => {
        await appendAudit(tx, {
          module: 'master-data',
          entity: 'style',
          entityId: uuidv7(),
          action: 'insert',
          branchId: null,
          fields: [{ field: 'name', after: 'Roll' }],
        });
        throw new Error('nope');
      }),
    ).rejects.toThrow('nope');
    expect(await countEntries(database.adminUrl)).toBe(before);

    const styleId = uuidv7();
    const sizeId = uuidv7();
    const changeSetId = await withAuditedTransaction(
      database.app,
      verified(tenantA),
      anyBranch,
      actor,
      async (tx, id) => {
        expect(await currentChangeSetId(tx)).toBe(id);
        await appendAudit(tx, {
          module: 'master-data',
          entity: 'style',
          entityId: styleId,
          action: 'insert',
          branchId: null,
          fields: [
            { field: 'note', after: null },
            { field: 'name', after: 'Tee' },
          ],
        });
        await appendAudit(tx, {
          module: 'master-data',
          entity: 'size',
          entityId: sizeId,
          action: 'insert',
          branchId: branchA,
          fields: [{ field: 'code', after: 'M' }],
        });
        await appendAudit(tx, {
          module: 'master-data',
          entity: 'style',
          entityId: styleId,
          action: 'update',
          branchId: null,
          fields: [
            { field: 'name', before: 'Tee', after: 'Tee' },
            { field: 'code', before: 'old', after: 'new' },
          ],
        });
        return id;
      },
    );

    const rows = await withScopedTransaction(database.app, verified(tenantA), anyBranch, (tx) =>
      tx.select().from(auditEntry),
    );
    const ids = new Set(rows.map((row) => row.changeSetId));
    expect(ids).toEqual(new Set([changeSetId]));
    expect(rows.map((row) => row.fieldName).sort()).toEqual(['code', 'code', 'name', 'note']);
    expect(
      rows.every((row) => row.actorType === 'integrator' && row.actorLabel === 'ERP integration'),
    ).toBe(true);
    expect(await jsonNullFlags(database.adminUrl, 'note')).toEqual({
      beforeAbsent: true,
      afterJsonNull: true,
    });

    await expect(
      appendAudit(database.app, {
        module: 'master-data',
        entity: 'style',
        entityId: styleId,
        action: 'update',
        branchId: null,
        fields: [{ field: 'name', before: 'a', after: 'b' }],
      }),
    ).rejects.toBeInstanceOf(AuditSessionError);

    await expect(
      withAuditedTransaction(database.app, verified(tenantA), anyBranch, actor, (tx) =>
        appendAudit(tx, {
          module: 'master-data',
          entity: 'style',
          entityId: styleId,
          action: 'update',
          branchId: null,
          fields: [{ field: 'blob', after: 'x'.repeat(8192) }],
        }),
      ),
    ).rejects.toBeInstanceOf(AuditInputError);
    expect(await countEntries(database.adminUrl)).toBe(before + 4);
  });

  it('keeps insert and select only, and the trigger rejects owner mutations', async () => {
    expect(await tablePrivileges(database.adminUrl, 'audit', 'audit_entry')).toEqual([
      'INSERT',
      'SELECT',
    ]);
    expect(await tryAppMutation(database.appUrl, 'update')).toBe('42501');
    expect(await tryAppMutation(database.appUrl, 'delete')).toBe('42501');
    expect(await tryAppMutation(database.appUrl, 'truncate')).toBe('42501');

    await withAuditedTransaction(database.app, verified(tenantA), anyBranch, actor, (tx) =>
      appendAudit(tx, {
        module: 'master-data',
        entity: 'style',
        entityId: uuidv7(),
        action: 'insert',
        branchId: null,
        fields: [{ field: 'name', after: 'Row' }],
      }),
    );
    expect(await tryOwnerMutation(database.adminUrl, tenantA, 'update')).toBe('55000');
    expect(await tryOwnerMutation(database.adminUrl, tenantA, 'delete')).toBe('55000');
    expect(await tryOwnerMutation(database.adminUrl, tenantA, 'truncate')).toBe('55000');

    const again = await migrate({
      migrationUrl: database.adminUrl,
      appUrl: database.appUrl,
      modules,
      check: false,
    });
    expect(again.applied).toEqual([]);
    expect(await tablePrivileges(database.adminUrl, 'audit', 'audit_entry')).toEqual([
      'INSERT',
      'SELECT',
    ]);
  });

  it('returns one record history, paged, and hides other branches and tenants', async () => {
    const styleId = uuidv7();
    const otherId = uuidv7();
    const masterId = uuidv7();
    await withAuditedTransaction(database.app, verified(tenantA), anyBranch, actor, async (tx) => {
      await appendAudit(tx, {
        module: 'master-data',
        entity: 'style',
        entityId: styleId,
        action: 'update',
        branchId: branchA,
        fields: [
          { field: 'alpha', before: '1', after: '2' },
          { field: 'beta', before: '1', after: '2' },
          { field: 'gamma', before: '1', after: '2' },
        ],
      });
      await appendAudit(tx, {
        module: 'master-data',
        entity: 'style',
        entityId: otherId,
        action: 'update',
        branchId: branchB,
        fields: [{ field: 'alpha', before: '1', after: '2' }],
      });
      await appendAudit(tx, {
        module: 'master-data',
        entity: 'style',
        entityId: masterId,
        action: 'update',
        branchId: null,
        fields: [{ field: 'alpha', before: '1', after: '2' }],
      });
    });

    const auth = verified(tenantA);
    const first = await withScopedTransaction(database.app, auth, branchAOnly, (tx) =>
      listRecordHistory(
        tx,
        { module: 'master-data', entity: 'style', entityId: styleId, limit: 2 },
        visibleBranches,
      ),
    );
    expect(first.items.map((item) => item.fieldName)).toEqual(['gamma', 'beta']);
    expect(first.items.every((item) => item.branchId === branchA)).toBe(true);
    expect(first.nextCursor).toEqual(expect.any(String));

    const second = await withScopedTransaction(database.app, auth, branchAOnly, (tx) =>
      listRecordHistory(
        tx,
        {
          module: 'master-data',
          entity: 'style',
          entityId: styleId,
          limit: 2,
          cursor: first.nextCursor ?? '',
        },
        visibleBranches,
      ),
    );
    expect(second.items.map((item) => item.fieldName)).toEqual(['alpha']);
    expect(second.nextCursor).toBeNull();

    const namedId = uuidv7();
    await withAuditedTransaction(database.app, verified(tenantA), anyBranch, actor, async (tx) => {
      await appendAudit(tx, {
        module: 'master-data',
        entity: 'style',
        entityId: namedId,
        action: 'insert',
        branchId: null,
        fields: [{ field: 'name', after: 'Roll' }],
      });
    });
    const named = await withAuditedTransaction(
      database.app,
      verified(tenantA),
      anyBranch,
      actor,
      (tx) =>
        listRecordHistory(
          tx,
          { module: 'master-data', entity: 'style', entityId: namedId, limit: 5 },
          [],
        ),
    );
    expect(named.items).toEqual([
      expect.objectContaining({ fieldName: 'name', before: null, after: 'Roll' }),
    ]);

    const hidden = await withScopedTransaction(database.app, auth, branchAOnly, (tx) =>
      listRecordHistory(
        tx,
        { module: 'master-data', entity: 'style', entityId: otherId },
        visibleBranches,
      ),
    );
    expect(hidden.items).toEqual([]);

    const master = await withScopedTransaction(database.app, auth, branchAOnly, (tx) =>
      listRecordHistory(
        tx,
        { module: 'master-data', entity: 'style', entityId: masterId },
        visibleBranches,
      ),
    );
    expect(master.items).toHaveLength(1);
    expect(master.items[0]?.branchId).toBeNull();

    const otherTenant = await withScopedTransaction(
      database.app,
      verified(tenantB),
      branchAOnly,
      (tx) => tx.select().from(auditEntry),
    );
    expect(otherTenant).toEqual([]);

    const unset = await database.app.select().from(auditEntry);
    expect(unset).toEqual([]);

    await expect(
      withAuditedTransaction(database.app, verified(tenantA), branchAOnly, actor, (tx) =>
        appendAudit(tx, {
          module: 'master-data',
          entity: 'style',
          entityId: styleId,
          action: 'update',
          branchId: branchB,
          fields: [{ field: 'alpha', before: '2', after: '3' }],
        }),
      ),
    ).rejects.toBeInstanceOf(AuditInputError);
  });
});

describe('PERF-T02 audit rows of one command', () => {
  const tenantId = uuidv7();
  const branchA = uuidv7();
  const branchB = uuidv7();
  const actor: AuditActor = { type: 'integrator', id: uuidv7(), label: 'ERP integration' };
  const auth: VerifiedAuthContext = {
    tenantId,
    userId: uuidv7(),
    assignment: { level: 'corporate' },
  };
  const anyBranch = scope();

  beforeEach(async () => {
    await database.reset();
  });

  function change(index: number, branchId: string | null = null): AuditChange {
    return {
      module: 'master-data',
      entity: 'style',
      entityId: uuidv7(),
      action: 'insert',
      branchId,
      fields: [
        { field: 'code', after: `STY-${index}` },
        { field: 'name', after: `style_${index}` },
        { field: 'note', after: null },
      ],
    };
  }

  function changes(count: number, branchId: string | null = null): AuditChange[] {
    return Array.from({ length: count }, (_, index) => change(index, branchId));
  }

  async function storedRows(tx: AppDatabase) {
    return tx.select().from(auditEntry).orderBy(auditEntry.id);
  }

  it('PERF-T02 TC1 one audit change costs one settings read and one insert', async () => {
    const counting = countingDatabase(database.appUrl, 2);
    try {
      let statements = 0;
      await withAuditedTransaction(counting.db, auth, anyBranch, actor, async (tx) => {
        counting.reset();
        await appendAudit(tx, change(0));
        statements = counting.statements();
      });
      expect(statements).toBe(2);
    } finally {
      await counting.end();
    }
  });

  it('PERF-T02 TC2 fifty changes cost two statements and store what fifty single appends store', async () => {
    const counting = countingDatabase(database.appUrl, 2);
    try {
      const batch = changes(50);
      let statements = 0;
      const rows = await withAuditedTransaction(counting.db, auth, anyBranch, actor, async (tx) => {
        counting.reset();
        await appendAudits(tx, batch);
        statements = counting.statements();
        for (const change of batch) {
          await appendAudit(tx, change);
        }
        return storedRows(tx);
      });
      expect(statements).toBe(2);
      expect(rows).toHaveLength(300);
      const withoutId = (list: typeof rows) => list.map((row) => ({ ...row, id: null }));
      expect(withoutId(rows.slice(0, 150))).toEqual(withoutId(rows.slice(150)));
    } finally {
      await counting.end();
    }
  });

  it('PERF-T02 TC3 a change outside the session branch list refuses the whole batch and writes no row', async () => {
    const batch = [
      change(0, branchA),
      change(1, branchA),
      change(2, branchB),
      change(3, branchA),
      change(4, branchA),
    ];
    await expect(
      withAuditedTransaction(database.app, auth, scope([branchA]), actor, (tx) =>
        appendAudits(tx, batch),
      ),
    ).rejects.toThrow(new AuditInputError('branchId is outside the session branch list.'));
    expect(await countEntries(database.adminUrl)).toBe(0);
  });

  it.each([
    [
      'PERF-T02 TC3 a transaction with no tenant keeps its error',
      'The transaction has no tenant.',
      (run: (tx: AppDatabase) => Promise<void>) => database.app.transaction(run),
    ],
    [
      'PERF-T02 TC3 a transaction with no change set keeps its error',
      'The transaction has no change set.',
      (run: (tx: AppDatabase) => Promise<void>) =>
        withScopedTransaction(database.app, auth, anyBranch, run),
    ],
  ])('%s', async (_name, message, open) => {
    await expect(open((tx) => appendAudits(tx, [change(0)]))).rejects.toThrow(
      new AuditSessionError(message),
    );
    expect(await countEntries(database.adminUrl)).toBe(0);
  });

  it('PERF-T02 TC4 twelve hundred changes store all thirty-six hundred rows in order', async () => {
    const batch = changes(1200);
    const rows = await withAuditedTransaction(database.app, auth, anyBranch, actor, async (tx) => {
      await appendAudits(tx, batch);
      return storedRows(tx);
    });
    const expected = batch.flatMap((change) =>
      change.fields.map((field) => [change.entityId, field.field]),
    );
    expect(rows.map((row) => [row.entityId, row.fieldName])).toEqual(expected);
  });

  it('PERF-T02 TC5 a module given a host pool uses it and leaves it open when closed', async () => {
    const pool = createPool(database.appUrl, 2);
    try {
      const host = { pool, db: createDatabase(pool) };
      const registered = AuditModule.register({
        databaseUrl: database.appUrl,
        authorizer: denyAllHistoryAuthorizer,
        resolver: anyBranch,
        ...host,
      });
      expect(registered.providers).toContainEqual({ provide: AUDIT_HOST_DATABASE, useValue: host });
      const hosted = new AuditDatabaseService(database.appUrl, host);
      expect(hosted.db).toBe(host.db);
      await hosted.onModuleDestroy();
      await expect(host.db.select().from(auditEntry).limit(1)).resolves.toEqual([]);

      const owned = new AuditDatabaseService(database.appUrl);
      await owned.db.select().from(auditEntry).limit(1);
      await owned.onModuleDestroy();
      await expect(owned.db.select().from(auditEntry).limit(1)).rejects.toThrow();
    } finally {
      await pool.end();
    }
  });
});
