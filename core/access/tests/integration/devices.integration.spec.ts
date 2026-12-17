import { eq } from 'drizzle-orm';
import { jsonb, pgSchema, uuid } from 'drizzle-orm/pg-core';
import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import type { DeviceData } from '@loomtiq/contracts';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import { enrolDevice, listDevices, revokeDevice } from '../../application/devices';
import type {
  EnrolledFloorDevice,
  FloorDeviceRecord,
  FloorDirectory,
  IdentityDirectory,
  RevokeDeviceOutcome,
} from '../../application/identity';
import { devicesEdit, devicesSave, devicesView, permissions } from '../../domain/permissions';
import { PRODUCT_KEY } from '../product-key';

const database = useTestDatabase();

const receiptProbe = pgSchema('write').table('command_receipt', {
  commandId: uuid('command_id').primaryKey(),
  result: jsonb('result'),
});

const BRANCH = uuidv7();
const OTHER_BRANCH = uuidv7();

describe('floor devices (ACC-A01)', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const resolver: ScopeResolver = {
    resolve: (auth) =>
      Promise.resolve({
        branchIds: auth.assignment.level === 'branch' ? [auth.assignment.branchId] : [BRANCH],
        companyIds: [],
      }),
  };
  const everything = new Set(permissions.map((item) => permissionKey(item)));

  beforeEach(async () => {
    await database.reset();
  });

  it('ACC-A01 TC1 enrols a device, answers its credential once, and audits the branch and label without it', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const body = enrolment({ locationLabel: 'Cutting hall' });
    const enrolled = await enrolDevice(deps, actor, body);
    const device = enrolled.data;
    expect(device).toMatchObject({
      branchId: BRANCH,
      locationLabel: 'Cutting hall',
      state: 'active',
      version: 1,
    });
    const credential = floor.credentialOf(device.id);
    expect(device.deviceCredential).toBe(credential);

    const history = await historyFor(tenantId, actor, device.id);
    const changes = history.items.map((item) => [item.fieldName, item.before, item.after]);
    expect(changes).toEqual(
      expect.arrayContaining([
        ['branch_id', null, BRANCH],
        ['location_label', null, 'Cutting hall'],
      ]),
    );
    expect(JSON.stringify(history.items)).not.toContain(credential);
    const receipt = await receiptResult(tenantId, body.commandId);
    expect(JSON.stringify(receipt)).not.toContain(credential);
    expect(floor.enrolledBy).toBe('EMP-1');
  });

  it('ACC-A01 TC1 lists devices by state, with active as the default', async () => {
    const { deps } = setup();
    const actor = principal(uuidv7());
    const first = (await enrolDevice(deps, actor, enrolment())).data;
    await enrolDevice(deps, actor, enrolment());
    await revokeDevice(deps, actor, { id: first.id, body: { commandId: uuidv7(), version: 1 } });

    expect((await listDevices(deps, actor, {})).data).toHaveLength(1);
    expect((await listDevices(deps, actor, { state: 'revoked' })).data).toHaveLength(1);
    expect((await listDevices(deps, actor, { state: 'all' })).data).toHaveLength(2);
    await expect(listDevices(deps, actor, { state: 'later' })).rejects.toMatchObject({
      code: 'WRITE-001',
    });
  });

  it('ACC-A01 TC1 never lets one customer list or revoke the devices of another', async () => {
    const { deps } = setup();
    const owner = principal(uuidv7());
    const stranger = principal(uuidv7());
    const device = (await enrolDevice(deps, owner, enrolment())).data;

    expect((await listDevices(deps, stranger, { state: 'all' })).data).toEqual([]);
    await expect(
      revokeDevice(deps, stranger, { id: device.id, body: { commandId: uuidv7(), version: 1 } }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
  });

  it('ACC-A01 TC2 refuses every device route when the host passes no floor port', async () => {
    const withoutFloor = hostDeps();
    const actor = principal(uuidv7());
    await expect(listDevices(withoutFloor, actor, {})).rejects.toMatchObject({ code: 'WRITE-002' });
    await expect(enrolDevice(withoutFloor, actor, enrolment())).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(
      revokeDevice(withoutFloor, actor, {
        id: uuidv7(),
        body: { commandId: uuidv7(), version: 1 },
      }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
  });

  it('ACC-A01 TC3 refuses a caller without the key, and a caller outside the corporate scope', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const without = (key: string) =>
      principal(tenantId, new Set([...everything].filter((item) => item !== key)));
    const device = (await enrolDevice(deps, principal(tenantId), enrolment())).data;

    await expect(listDevices(deps, without(permissionKey(devicesView)), {})).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(
      enrolDevice(deps, without(permissionKey(devicesSave)), enrolment()),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      revokeDevice(deps, without(permissionKey(devicesEdit)), {
        id: device.id,
        body: {
          commandId: uuidv7(),
          version: 1,
        },
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });

    const atBranch: AdminPrincipal = {
      loginId: 'EMP-1',
      permissions: everything,
      auth: { tenantId, userId: uuidv7(), assignment: { level: 'branch', branchId: BRANCH } },
      scope: { branchIds: [BRANCH], companyIds: [] },
    };
    await expect(enrolDevice(deps, atBranch, enrolment())).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    expect(floor.count(tenantId)).toBe(1);
  });

  it('ACC-A01 TC4 refuses a stale version as WRITE-003 and revokes nothing', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const device = (await enrolDevice(deps, actor, enrolment())).data;
    floor.touch(device.id);

    await expect(
      revokeDevice(deps, actor, { id: device.id, body: { commandId: uuidv7(), version: 1 } }),
    ).rejects.toMatchObject({ code: 'WRITE-003', conflict: { version: 2 } });
    expect((await listDevices(deps, actor, {})).data).toHaveLength(1);

    const revoked = await revokeDevice(deps, actor, {
      id: device.id,
      body: {
        commandId: uuidv7(),
        version: 2,
      },
    });
    expect(revoked.data).toMatchObject({ state: 'revoked', version: 3 });
    const history = await historyFor(tenantId, actor, device.id);
    expect(history.items.map((item) => [item.fieldName, item.before, item.after])).toContainEqual([
      'state',
      'active',
      'revoked',
    ]);
  });

  it('ACC-A01 TC5 answers a repeated command id with the stored device and makes no second one', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const body = enrolment({ locationLabel: 'Dock' });
    const first = (await enrolDevice(deps, actor, body)).data;
    const repeat = (await enrolDevice(deps, actor, body)).data;

    expect(repeat).toMatchObject({ id: first.id, deviceCredential: null });
    expect(floor.count(tenantId)).toBe(1);
    await expect(
      enrolDevice(deps, actor, { ...body, locationLabel: 'Gate' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(floor.count(tenantId)).toBe(1);
  });

  it('ACC-A01 TC5 revokes a repeated revoke command once', async () => {
    const { deps } = setup();
    const actor = principal(uuidv7());
    const device = (await enrolDevice(deps, actor, enrolment())).data;
    const body = { commandId: uuidv7(), version: 1 };
    const first = await revokeDevice(deps, actor, { id: device.id, body });
    const repeat = await revokeDevice(deps, actor, { id: device.id, body });

    expect(repeat).toEqual(first);
    await expect(
      revokeDevice(deps, actor, { id: device.id, body: { ...body, version: 2 } }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  // A label with a NUL byte passes the contract, then fails the audit and receipt writes in the
  // transaction, after IAM made the device.
  const unsavable = { locationLabel: 'a\u0000b' };

  it('ACC-A01 TC5 revokes the new device when the enrolment fails after IAM made it', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    await expect(enrolDevice(deps, principal(tenantId), enrolment(unsavable))).rejects.toThrow();
    expect(floor.count(tenantId)).toBe(1);
    expect(floor.countActive(tenantId)).toBe(0);
  });

  it('ACC-A01 TC5 reports a surplus device that could not be revoked, and keeps the original error', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    floor.failNextRevoke(new Error('IAM is down'));
    const failure = await enrolDevice(deps, principal(tenantId), enrolment(unsavable)).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).not.toContain('IAM is down');
    expect(floor.countActive(tenantId)).toBe(1);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('IAM is down');
    expect(reports[0]).toContain('could not be saved (');
  });

  it('ACC-A01 TC5 answers the stored device, and revokes its own, when another call with the command id wins', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const body = enrolment();
    const won: { device?: DeviceData } = {};
    floor.onNextEnrol(async () => {
      won.device = (await enrolDevice(deps, actor, body)).data;
    });

    const answer = (await enrolDevice(deps, actor, body)).data;

    expect(won.device).toBeDefined();
    expect(answer).toMatchObject({ id: won.device?.id, deviceCredential: null });
    expect(floor.count(tenantId)).toBe(2);
    expect(floor.countActive(tenantId)).toBe(1);
    expect(reports).toEqual([]);
  });

  it('ACC-A01 TC5 answers the stored device when the winner is found and the surplus revoke fails', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const body = enrolment();
    floor.onNextEnrol(async () => {
      await enrolDevice(deps, actor, body);
      floor.failNextRevoke(new Error('IAM is down'));
    });

    const answer = (await enrolDevice(deps, actor, body)).data;

    expect(answer.deviceCredential).toBeNull();
    expect(reports).toHaveLength(1);
    expect(floor.countActive(tenantId)).toBe(2);
  });

  it('ACC-A01 TC4 refuses a second revoke of a device that is already revoked, naming its old version', async () => {
    const { deps } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const device = (await enrolDevice(deps, actor, enrolment())).data;
    await revokeDevice(deps, actor, {
      id: device.id,
      body: { commandId: uuidv7(), version: 1 },
    });

    await expect(
      revokeDevice(deps, actor, { id: device.id, body: { commandId: uuidv7(), version: 1 } }),
    ).rejects.toMatchObject({ code: 'WRITE-003', conflict: { version: 2 } });
    const history = await historyFor(tenantId, actor, device.id);
    expect(history.items.filter((item) => item.fieldName === 'state')).toHaveLength(2);
  });

  it('ACC-A01 TC6 refuses a branch outside the caller scope and enrols nothing', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    await expect(
      enrolDevice(deps, principal(tenantId), enrolment({ branchId: OTHER_BRANCH })),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    expect(floor.count(tenantId)).toBe(0);
  });

  it('ACC-A01 refuses unknown fields, a missing command id and a path that is not an id', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    await expect(enrolDevice(deps, actor, { ...enrolment(), tenantId })).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    await expect(
      enrolDevice(deps, actor, { branchId: BRANCH, locationLabel: null }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'commandId' }] });
    await expect(
      revokeDevice(deps, actor, { id: 'not-an-id', body: { commandId: uuidv7(), version: 1 } }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(floor.count(tenantId)).toBe(0);
  });

  function hostDeps(): AdminDeps {
    return {
      db: database.app,
      catalogue,
      resolver,
      identity: unusedIdentity,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-12-17'),
    };
  }

  function setup(): { deps: AdminDeps; floor: FakeFloor; reports: string[] } {
    const floor = new FakeFloor();
    const reports: string[] = [];
    const report = (message: string) => reports.push(message);
    return { deps: { ...hostDeps(), floor, report }, floor, reports };
  }

  function receiptResult(tenantId: string, commandId: string) {
    return withScopedTransaction(
      database.app,
      { tenantId, userId: uuidv7(), assignment: { level: 'corporate' } },
      resolver,
      async (tx) => {
        const [row] = await tx
          .select({ result: receiptProbe.result })
          .from(receiptProbe)
          .where(eq(receiptProbe.commandId, commandId));
        return row?.result;
      },
    );
  }

  function principal(tenantId: string, granted: ReadonlySet<string> = everything): AdminPrincipal {
    return {
      loginId: 'EMP-1',
      permissions: granted,
      auth: { tenantId, userId: uuidv7(), assignment: { level: 'corporate' } },
      scope: { branchIds: [BRANCH], companyIds: [] },
    };
  }

  function historyFor(tenantId: string, actor: AdminPrincipal, entityId: string) {
    return withAuditedTransaction(
      database.app,
      { tenantId, userId: actor.auth?.userId ?? '', assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: actor.auth?.userId ?? '', label: 'EMP-1' },
      (tx) =>
        listRecordHistory(tx, { module: 'access', entity: 'floor_device', entityId, limit: 50 }, [
          BRANCH,
        ]),
    );
  }
});

function enrolment(changes: Record<string, unknown> = {}) {
  return { commandId: uuidv7(), branchId: BRANCH, locationLabel: null, ...changes };
}

/** IAM's device store, in memory: the version check and the revoke are one step. */
class FakeFloor implements FloorDirectory {
  private readonly rows = new Map<
    string,
    { organizationId: string; record: EnrolledFloorDevice }
  >();
  enrolledBy: string | null = null;
  private revokeFailure: Error | null = null;
  private beforeEnrol: (() => Promise<void>) | null = null;

  failNextRevoke(error: Error): void {
    this.revokeFailure = error;
  }

  /** Runs once, inside the next enrolment, before IAM makes the device. */
  onNextEnrol(run: () => Promise<void>): void {
    this.beforeEnrol = run;
  }

  credentialOf(id: string): string {
    return this.rows.get(id)?.record.deviceCredential ?? '';
  }

  count(organizationId: string): number {
    return this.owned(organizationId).length;
  }

  countActive(organizationId: string): number {
    return this.owned(organizationId).filter((row) => row.state === 'active').length;
  }

  /** Another caller changes the device. */
  touch(id: string): void {
    const row = this.rows.get(id);
    if (row) {
      row.record.version += 1;
    }
  }

  async enrolDevice(input: {
    organizationId: string;
    branchId: string;
    locationLabel: string | null;
    enrolledBy: string;
  }): Promise<EnrolledFloorDevice> {
    const before = this.beforeEnrol;
    this.beforeEnrol = null;
    await before?.();
    this.enrolledBy = input.enrolledBy;
    const record: EnrolledFloorDevice = {
      id: uuidv7(),
      branchId: input.branchId,
      locationLabel: input.locationLabel,
      state: 'active',
      enrolledAt: new Date(),
      revokedAt: null,
      lastSeenAt: null,
      version: 1,
      updatedAt: new Date(),
      updatedBy: input.enrolledBy,
      deviceCredential: `credential-${uuidv7()}`,
    };
    this.rows.set(record.id, { organizationId: input.organizationId, record });
    return { ...record };
  }

  listDevices(input: {
    organizationId: string;
    state: 'active' | 'revoked' | 'all';
  }): Promise<FloorDeviceRecord[]> {
    return Promise.resolve(
      this.owned(input.organizationId).filter(
        (row) => input.state === 'all' || row.state === input.state,
      ),
    );
  }

  revokeDevice(input: {
    organizationId: string;
    id: string;
    expectedVersion: number;
    revokedBy: string;
  }): Promise<RevokeDeviceOutcome> {
    if (this.revokeFailure) {
      const failure = this.revokeFailure;
      this.revokeFailure = null;
      return Promise.reject(failure);
    }
    const row = this.rows.get(input.id);
    if (row?.organizationId !== input.organizationId) {
      return Promise.resolve({ status: 'not-found' });
    }
    // As IAM does: a device that is already revoked is answered as it is, whatever the version.
    if (row.record.state === 'revoked') {
      return Promise.resolve({ status: 'revoked', device: this.plain(row.record) });
    }
    if (row.record.version !== input.expectedVersion) {
      return Promise.resolve({ status: 'stale', current: this.plain(row.record) });
    }
    Object.assign(row.record, {
      state: 'revoked',
      revokedAt: new Date(),
      version: row.record.version + 1,
      updatedAt: new Date(),
      updatedBy: input.revokedBy,
    });
    return Promise.resolve({ status: 'revoked', device: this.plain(row.record) });
  }

  issueBadge(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  revokeBadge(): Promise<void> {
    return Promise.reject(new Error('not used'));
  }

  issuePin(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  private owned(organizationId: string): FloorDeviceRecord[] {
    return [...this.rows.values()]
      .filter((row) => row.organizationId === organizationId)
      .map((row) => this.plain(row.record));
  }

  private plain(record: EnrolledFloorDevice): FloorDeviceRecord {
    return {
      id: record.id,
      branchId: record.branchId,
      locationLabel: record.locationLabel,
      state: record.state,
      enrolledAt: record.enrolledAt,
      revokedAt: record.revokedAt,
      lastSeenAt: record.lastSeenAt,
      version: record.version,
      updatedAt: record.updatedAt,
      updatedBy: record.updatedBy,
    };
  }
}

const notUsed = () => Promise.reject(new Error('not used'));

/** These tests never reach IAM's login side. */
const unusedIdentity: IdentityDirectory = {
  createLogin: notUsed,
  issueTemporaryPassword: notUsed,
  updateLogin: notUsed,
  discardLogin: notUsed,
  revokeSessions: notUsed,
  disableLogin: notUsed,
  enableLogin: notUsed,
  findLoginUserId: notUsed,
  readPolicy: notUsed,
  savePolicy: notUsed,
  listNotices: notUsed,
  readNotice: notUsed,
  createNotice: notUsed,
  saveNotice: notUsed,
  changePassword: notUsed,
  checkUnlockPassword: notUsed,
  takeSignInEvents: notUsed,
  acknowledgeSignInEvents: notUsed,
  readPasswordChangedAt: notUsed,
  countOtherSessions: notUsed,
  endOtherSessions: notUsed,
  endSignIns: notUsed,
};
