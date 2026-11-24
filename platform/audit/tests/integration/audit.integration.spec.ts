import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { auditEntry } from '../../infra/schema';
import {
  appendAudit,
  currentChangeSetId,
  listRecordHistory,
  withAuditedTransaction,
  type AuditActor,
} from '../../src';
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
