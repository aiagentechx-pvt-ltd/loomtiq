import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import type { AdminPrincipal } from '../../application/admin';
import { removeDeadPushTokens } from '../../application/push-device-removal';
import { permissions, pushDeviceEdit } from '../../domain/permissions';
import { registerPushDevice, unregisterPushDevice } from '../../application/push-device';
import { pushTokensForUsers } from '../../infra/push-device-repository';
import { appUser, pushDevice } from '../../infra/schema';

const database = useTestDatabase();

const resolver: ScopeResolver = {
  resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }),
};
// The test database exists only after beforeAll, so db is read when a test runs.
const deps = {
  get db() {
    return database.app;
  },
  catalogue: new PermissionCatalogue(),
  resolver,
};

function scoped<T>(tenantId: string, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(
    database.app,
    { tenantId, userId: uuidv7(), assignment: { level: 'corporate' } },
    resolver,
    run,
  );
}

async function seedUser(tenantId: string, loginId: string): Promise<string> {
  const id = uuidv7();
  await scoped(tenantId, (tx) =>
    tx.insert(appUser).values({
      id,
      tenantId,
      employeeCode: loginId,
      employeeCodeKey: loginId.toLowerCase(),
      displayName: loginId,
      createdBy: id,
      updatedBy: id,
    }),
  );
  return id;
}

function personAt(tenantId: string, userId: string): AdminPrincipal {
  return {
    loginId: 'E-FIELD',
    permissions: new Set(),
    auth: { tenantId, userId, assignment: { level: 'corporate' } },
    scope: { branchIds: [], companyIds: [] },
  };
}

function registration(changes: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    deviceInstallId: uuidv7(),
    platform: 'android',
    token: 'fcm-token-1',
    appVersion: '1.0.0',
    ...changes,
  };
}

/** Asha registers a device, then Ravi signs in on the same install and takes it over. */
async function deviceTakenOver(tenantId: string) {
  const asha = await seedUser(tenantId, 'E-ASHA');
  const ravi = await seedUser(tenantId, 'E-RAVI');
  const first = registration();
  await registerPushDevice(deps, personAt(tenantId, asha), first);
  await registerPushDevice(
    deps,
    personAt(tenantId, ravi),
    registration({ deviceInstallId: first.deviceInstallId, token: 'fcm-token-ravi' }),
  );
  return { asha, ravi, deviceInstallId: first.deviceInstallId };
}

function tokensOf(tenantId: string, userIds: string[]) {
  return scoped(tenantId, (tx) => pushTokensForUsers(tx, userIds));
}

function historyOf(tenantId: string, userId: string, entityId: string) {
  return withAuditedTransaction(
    database.app,
    { tenantId, userId, assignment: { level: 'corporate' } },
    resolver,
    { type: 'user', id: userId, label: 'E-FIELD' },
    (tx) =>
      listRecordHistory(tx, { module: 'access', entity: 'push_device', entityId, limit: 50 }, []),
  );
}

describe('device push tokens (PUSH-T01)', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('PUSH-T01 TC2 register stores the token for the caller and audits it without the token', async () => {
    const tenantId = uuidv7();
    const userId = await seedUser(tenantId, 'E-ASHA');
    const body = registration({ token: 'secret-fcm-token' });

    const result = await registerPushDevice(deps, personAt(tenantId, userId), body);

    expect(result).toEqual({ commandId: body.commandId, deviceInstallId: body.deviceInstallId });
    expect(await tokensOf(tenantId, [userId])).toEqual([
      {
        userId,
        deviceInstallId: body.deviceInstallId,
        platform: 'android',
        token: 'secret-fcm-token',
      },
    ]);
    const [row] = await scoped(tenantId, (tx) => tx.select().from(pushDevice));
    const history = await historyOf(tenantId, userId, row?.id ?? '');
    expect(history.items.length).toBeGreaterThan(0);
    expect(history.items.find((item) => item.fieldName === 'app_version')?.after).toBe('1.0.0');
    expect(JSON.stringify(history.items)).not.toContain('secret-fcm-token');
  });

  it('PUSH-T01 TC2 the same install id again replaces the token and keeps one row', async () => {
    const tenantId = uuidv7();
    const userId = await seedUser(tenantId, 'E-ASHA');
    const first = registration();
    await registerPushDevice(deps, personAt(tenantId, userId), first);

    await registerPushDevice(
      deps,
      personAt(tenantId, userId),
      registration({
        deviceInstallId: first.deviceInstallId,
        token: 'fcm-token-2',
        appVersion: '1.1.0',
      }),
    );

    const rows = await scoped(tenantId, (tx) => tx.select().from(pushDevice));
    expect(rows).toEqual([
      expect.objectContaining({ userId, token: 'fcm-token-2', appVersion: '1.1.0', version: 2 }),
    ]);
  });

  it('PUSH-T01 TC2 another person signing in on the same device takes it over', async () => {
    const tenantId = uuidv7();
    const { asha, ravi } = await deviceTakenOver(tenantId);

    expect(await tokensOf(tenantId, [asha])).toEqual([]);
    expect(await tokensOf(tenantId, [ravi])).toEqual([
      expect.objectContaining({ userId: ravi, token: 'fcm-token-ravi' }),
    ]);
  });

  it('PUSH-T01 TC2 a replay with the same command id returns the same result and writes once', async () => {
    const tenantId = uuidv7();
    const userId = await seedUser(tenantId, 'E-ASHA');
    const body = registration();

    const first = await registerPushDevice(deps, personAt(tenantId, userId), body);
    const replay = await registerPushDevice(deps, personAt(tenantId, userId), body);

    expect(replay).toEqual(first);
    const rows = await scoped(tenantId, (tx) => tx.select().from(pushDevice));
    expect(rows).toEqual([expect.objectContaining({ version: 1 })]);
    await expect(
      registerPushDevice(deps, personAt(tenantId, userId), { ...body, token: 'another-token' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('PUSH-T01 TC3 unregister removes the token and the host no longer reads it', async () => {
    const tenantId = uuidv7();
    const userId = await seedUser(tenantId, 'E-ASHA');
    const body = registration();
    await registerPushDevice(deps, personAt(tenantId, userId), body);

    const result = await unregisterPushDevice(deps, personAt(tenantId, userId), {
      commandId: uuidv7(),
      deviceInstallId: body.deviceInstallId,
    });

    expect(result).toMatchObject({ deviceInstallId: body.deviceInstallId, removed: true });
    expect(await tokensOf(tenantId, [userId])).toEqual([]);
    expect(await scoped(tenantId, (tx) => tx.select().from(pushDevice))).toEqual([]);
  });

  it('PUSH-T01 TC3 unregister of a device with no token still answers and audits', async () => {
    const tenantId = uuidv7();
    const userId = await seedUser(tenantId, 'E-ASHA');
    const deviceInstallId = uuidv7();

    const result = await unregisterPushDevice(deps, personAt(tenantId, userId), {
      commandId: uuidv7(),
      deviceInstallId,
    });

    expect(result).toMatchObject({ deviceInstallId, removed: false });
    const history = await historyOf(tenantId, userId, deviceInstallId);
    expect(history.items.find((item) => item.fieldName === 'removed')?.after).toBe(false);
  });

  it('PUSH-T01 TC3 a late sign-out does not remove the device of the person who took it over', async () => {
    const tenantId = uuidv7();
    const { asha, ravi, deviceInstallId } = await deviceTakenOver(tenantId);

    const result = await unregisterPushDevice(deps, personAt(tenantId, asha), {
      commandId: uuidv7(),
      deviceInstallId,
    });

    expect(result.removed).toBe(false);
    expect(await tokensOf(tenantId, [ravi])).toHaveLength(1);
  });

  it('PUSH-T01 TC3 the host reads the tokens of several people in one call, none for no one', async () => {
    const tenantId = uuidv7();
    const asha = await seedUser(tenantId, 'E-ASHA');
    const ravi = await seedUser(tenantId, 'E-RAVI');
    const bystander = await seedUser(tenantId, 'E-MEERA');
    await registerPushDevice(deps, personAt(tenantId, asha), registration());
    await registerPushDevice(deps, personAt(tenantId, asha), registration({ token: 'fcm-asha-2' }));
    await registerPushDevice(deps, personAt(tenantId, ravi), registration());
    await registerPushDevice(deps, personAt(tenantId, bystander), registration());

    const tokens = await tokensOf(tenantId, [asha, ravi]);

    expect(tokens.map((token) => token.userId).sort()).toEqual([asha, asha, ravi].sort());
    expect(await tokensOf(tenantId, [])).toEqual([]);
  });

  it('PUSH-T01 TC4 a tenant reads and removes only its own tokens', async () => {
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    const inA = await seedUser(tenantA, 'E-ASHA');
    const inB = await seedUser(tenantB, 'E-ASHA');
    const bodyB = registration();
    await registerPushDevice(deps, personAt(tenantA, inA), registration());
    await registerPushDevice(deps, personAt(tenantB, inB), bodyB);

    expect(await tokensOf(tenantA, [inA, inB])).toEqual([expect.objectContaining({ userId: inA })]);
    const removed = await unregisterPushDevice(deps, personAt(tenantA, inA), {
      commandId: uuidv7(),
      deviceInstallId: bodyB.deviceInstallId,
    });
    expect(removed.removed).toBe(false);
    expect(await tokensOf(tenantB, [inB])).toHaveLength(1);
  });

  it('PUSH-T01 TC5 a person registers only for themself: a user id in the body is ignored', async () => {
    const tenantId = uuidv7();
    const asha = await seedUser(tenantId, 'E-ASHA');
    const ravi = await seedUser(tenantId, 'E-RAVI');

    await registerPushDevice(deps, personAt(tenantId, asha), registration({ userId: ravi }));

    const rows = await scoped(tenantId, (tx) => tx.select().from(pushDevice));
    expect(rows.map((row) => row.userId)).toEqual([asha]);
    expect(await tokensOf(tenantId, [ravi])).toEqual([]);
  });

  it('PUSH-T01 TC5 a request without a signed-in session is refused', async () => {
    const tenantId = uuidv7();
    const unsigned: AdminPrincipal = {
      loginId: 'E-NONE',
      permissions: new Set(),
      auth: null,
      scope: null,
    };

    await expect(registerPushDevice(deps, unsigned, registration())).rejects.toMatchObject({
      status: 403,
    });
    expect(await scoped(tenantId, (tx) => tx.select().from(pushDevice))).toEqual([]);
  });
});

describe('dead push token removal (PUSH-T02)', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);

  function systemCaller(tenantId: string): WriteCaller {
    const actorId = uuidv7();
    return {
      db: database.app,
      catalogue,
      resolver,
      auth: { tenantId, userId: actorId, assignment: { level: 'corporate' } },
      granted: new Set([permissionKey(pushDeviceEdit)]),
      scope: { branchIds: [], companyIds: [] },
      actor: { type: 'system', id: actorId, label: 'system: push token removal' },
    };
  }

  beforeEach(async () => {
    await database.reset();
  });

  it('PUSH-T02 TC3 removes the device whose token the push service refused, and keeps the others', async () => {
    const tenantId = uuidv7();
    const userId = await seedUser(tenantId, 'E-ASHA');
    await registerPushDevice(deps, personAt(tenantId, userId), registration({ token: 'dead' }));
    await registerPushDevice(deps, personAt(tenantId, userId), registration({ token: 'alive' }));

    const removed = await removeDeadPushTokens(systemCaller(tenantId), ['dead']);

    expect(removed).toBe(1);
    expect((await tokensOf(tenantId, [userId])).map((row) => row.token)).toEqual(['alive']);
  });

  it('PUSH-T02 TC3 a token that is already gone removes nothing and does not fail', async () => {
    const tenantId = uuidv7();
    const userId = await seedUser(tenantId, 'E-ASHA');
    await registerPushDevice(deps, personAt(tenantId, userId), registration({ token: 'alive' }));

    expect(await removeDeadPushTokens(systemCaller(tenantId), ['unknown'])).toBe(0);
    expect(await tokensOf(tenantId, [userId])).toHaveLength(1);
  });

  it('PUSH-T02 TC3 removal stays inside the tenant of the message', async () => {
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    const inA = await seedUser(tenantA, 'E-ASHA');
    const inB = await seedUser(tenantB, 'E-RAVI');
    await registerPushDevice(deps, personAt(tenantA, inA), registration({ token: 'same' }));
    await registerPushDevice(deps, personAt(tenantB, inB), registration({ token: 'same' }));

    expect(await removeDeadPushTokens(systemCaller(tenantA), ['same'])).toBe(1);
    expect(await tokensOf(tenantB, [inB])).toHaveLength(1);
  });
});
