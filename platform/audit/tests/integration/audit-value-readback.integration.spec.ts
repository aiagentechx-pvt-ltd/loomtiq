import { uuidv7 } from '@loomtiq/db';
import { auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import {
  appendAudit,
  listRecordHistory,
  withAuditedTransaction,
  type AuditActor,
  type AuditValue,
} from '../../src';

const LONG_DECIMAL = '123456789012345.123456';

const database = useTestDatabase();
const tenantId = uuidv7();
const auth = { tenantId, userId: uuidv7(), assignment: { level: 'corporate' } } as const;
const resolver: ScopeResolver = {
  resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }),
};
const actor: AuditActor = { type: 'user', id: auth.userId, label: 'E-1' };

describe('audited values read back', () => {
  const entityId = uuidv7();

  beforeEach(async () => {
    await database.reset();
  });

  async function auditAfterValue(value: AuditValue): Promise<void> {
    await withAuditedTransaction(database.app, auth, resolver, actor, async (tx) => {
      await appendAudit(tx, {
        module: 'master-data',
        entity: 'style',
        entityId,
        action: 'update',
        branchId: null,
        fields: [{ field: 'amount', after: value }],
      });
    });
  }

  async function readBack(): Promise<{ history: unknown; probe: unknown }> {
    return withScopedTransaction(database.app, auth, resolver, async (tx) => {
      const page = await listRecordHistory(
        tx,
        { module: 'master-data', entity: 'style', entityId, limit: 5 },
        [],
      );
      const rows = await tx.select().from(auditEntryProbe);
      return { history: page.items[0]?.after, probe: rows[0]?.afterValue };
    });
  }

  it('#986 TC1 reads a long decimal string back exactly as stored, in the history and the probe', async () => {
    await auditAfterValue(LONG_DECIMAL);
    expect(await readBack()).toEqual({ history: LONG_DECIMAL, probe: LONG_DECIMAL });
  });

  it('#986 TC1 keeps a short decimal string a string', async () => {
    await auditAfterValue('12.5');
    expect(await readBack()).toEqual({ history: '12.5', probe: '12.5' });
  });

  it('#986 TC1 keeps a string that looks like other JSON a string', async () => {
    await auditAfterValue('true');
    expect(await readBack()).toEqual({ history: 'true', probe: 'true' });
  });

  it.each([
    ['a number', 12.5],
    ['a boolean', true],
    ['an object', { amount: '12.5', count: 3 }],
    ['null', null],
  ] as const)('#986 TC2 reads %s back as stored', async (_label, stored) => {
    await auditAfterValue(stored);
    expect(await readBack()).toEqual({ history: stored, probe: stored });
  });
});
