import { listRecordHistory } from '@loomtiq/audit';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { applyOrgSeed, useTestDatabase } from '@loomtiq/testing';
import { orgScopeResolver } from '@loomtiq/org';
import type { WriteCaller } from '@loomtiq/write';
import type { SignInEventData } from '../../application/identity';
import { recordSignInEvent } from '../../application/sign-in-events';
import { permissions, signInEventEdit } from '../../domain/permissions';
import { withAccessTransaction } from '../../infra/transaction';
import { findUser, insertUser, recordSignIn, saveLastBranch } from '../../infra/repository';

const database = useTestDatabase();

describe('sign-in history and the last branch used', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  function tenant() {
    const found = database.fixture.tenants[0];
    if (!found) {
      throw new Error('the fixture needs a tenant');
    }
    return found;
  }

  function inUserTx<T>(
    userId: string,
    run: Parameters<typeof withAccessTransaction<T>>[3],
  ): Promise<T> {
    return withAccessTransaction(
      database.app,
      { tenantId: tenant().id, userId },
      orgScopeResolver(database.app),
      run,
    );
  }

  it('keeps the sign-in being replaced as the previous one', async () => {
    const userId = uuidv7();
    await inUserTx(userId, (tx) =>
      insertUser(tx, { tenantId: tenant().id, userId, loginId: 'E-HIST' }),
    );
    const first = new Date('2026-11-01T08:00:00Z');
    const second = new Date('2026-11-10T09:30:00Z');

    await inUserTx(userId, (tx) => recordSignIn(tx, userId, first));
    const afterFirst = await inUserTx(userId, (tx) => findUser(tx, userId));
    expect(afterFirst?.lastSignInAt).toEqual(first);
    expect(afterFirst?.previousSignInAt).toBeNull();

    await inUserTx(userId, (tx) => recordSignIn(tx, userId, second));
    const afterSecond = await inUserTx(userId, (tx) => findUser(tx, userId));
    expect(afterSecond?.lastSignInAt).toEqual(second);
    expect(afterSecond?.previousSignInAt).toEqual(first);
  });

  it('records the last branch without bumping the version', async () => {
    const userId = uuidv7();
    const branch = tenant().branches[0];
    if (!branch) {
      throw new Error('the fixture needs a branch');
    }
    const created = await inUserTx(userId, (tx) =>
      insertUser(tx, { tenantId: tenant().id, userId, loginId: 'E-LAST' }),
    );

    await inUserTx(userId, (tx) =>
      saveLastBranch(tx, userId, { level: 'corporate', branchId: branch.id, companyId: null }),
    );

    const after = await inUserTx(userId, (tx) => findUser(tx, userId));
    expect(after?.focus).toEqual({ level: 'corporate', branchId: branch.id, companyId: null });
    expect(after?.version).toBe(created.version);
  });

  describe('ACC-S01 the device of a sign-in event in the audit record', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register(permissions);

    function systemCaller(): WriteCaller {
      const actorId = uuidv7();
      return {
        db: database.app,
        catalogue,
        resolver: orgScopeResolver(database.app),
        auth: { tenantId: tenant().id, userId: actorId, assignment: { level: 'corporate' } },
        granted: new Set([permissionKey(signInEventEdit)]),
        scope: { branchIds: [], companyIds: [] },
        actor: { type: 'system', id: actorId, label: 'system: sign-in events' },
      };
    }

    function signInEvent(over: Partial<SignInEventData>): SignInEventData {
      return {
        id: uuidv7(),
        organizationId: tenant().id,
        at: new Date(),
        outcome: 'failure',
        category: 'wrong-password',
        userId: null,
        ip: '198.51.100.4',
        userAgent: 'Mozilla/5.0',
        ...over,
      };
    }

    async function auditedFields(eventId: string, entity: string) {
      const history = await inUserTx(uuidv7(), (tx) =>
        listRecordHistory(tx, { module: 'access', entity, entityId: eventId, limit: 50 }, []),
      );
      return history.items.map((entry) => ({ field: entry.fieldName, after: entry.after }));
    }

    it('ACC-S01 TC1 holds the device id of a floor device sign-in in the audit row', async () => {
      const deviceId = uuidv7();
      const event = signInEvent({ deviceId });

      expect(await recordSignInEvent(systemCaller(), event)).toBe('written');

      const fields = await auditedFields(event.id, 'failed_sign_in');
      expect(fields).toContainEqual({ field: 'device_id', after: deviceId });
    });

    it('ACC-S01 TC2 leaves the audit row as it was when the event has no device', async () => {
      const withoutDevice = signInEvent({});
      const withNullDevice = signInEvent({ deviceId: null });

      await recordSignInEvent(systemCaller(), withoutDevice);
      await recordSignInEvent(systemCaller(), withNullDevice);

      const expected = [
        { field: 'category', after: 'wrong-password' },
        { field: 'client_ip', after: '198.51.100.4' },
        { field: 'user_agent', after: 'Mozilla/5.0' },
        { field: 'write_outcome', after: 'created' },
      ];
      for (const event of [withoutDevice, withNullDevice]) {
        const fields = await auditedFields(event.id, 'failed_sign_in');
        expect([...fields].sort((a, b) => a.field.localeCompare(b.field))).toEqual(expected);
      }
    });
  });
});
