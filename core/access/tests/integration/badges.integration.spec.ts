import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import { issueBadge, revokeBadge } from '../../application/badges';
import type { FloorDirectory, IssuedFloorBadge } from '../../application/identity';
import { badgesEdit, badgesSave, permissions } from '../../domain/permissions';
import { insertAdminUser, insertUser } from '../../infra/repository';
import {
  corporateAdministrator,
  hostDepsWithoutFloor,
  readHistory,
  readReceiptResult,
} from './floor-test-support';

const database = useTestDatabase();

const BRANCH = uuidv7();
const FIRST_ISSUE_TIME = Date.parse('2026-12-17T08:00:00.000Z');
const ONE_MINUTE = 60_000;
const LIFETIME = 30 * 24 * 60 * ONE_MINUTE;

describe('floor badges (ACC-A02)', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const resolver: ScopeResolver = {
    resolve: () => Promise.resolve({ branchIds: [BRANCH], companyIds: [] }),
  };
  const everything = new Set(permissions.map((item) => permissionKey(item)));

  beforeEach(async () => {
    await database.reset();
  });

  it('ACC-A02 TC1 issues a badge, answers its QR text once, and audits the person and expiry without it', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const body = issuing(personId);

    const issued = (await issueBadge(deps, actor, body)).data;

    const qrText = floor.qrTextOf(personId);
    expect(issued).toMatchObject({ userId: personId, qrPayload: qrText });
    expect(issued.expiresAt).not.toBeNull();
    const history = await historyFor(tenantId, actor, personId);
    const changes = history.items.map((item) => [item.fieldName, item.before, item.after]);
    expect(changes).toEqual(
      expect.arrayContaining([
        ['user_id', null, personId],
        ['expires_at', null, issued.expiresAt],
      ]),
    );
    expect(JSON.stringify(history.items)).not.toContain(qrText);
    const receipt = await receiptResult(tenantId, body.commandId);
    expect(JSON.stringify(receipt)).not.toContain(qrText);
    expect(floor.issuedBy).toBe('EMP-1');
  });

  it('ACC-A02 TC2 revokes and audits the old badge when a second one is issued', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const first = (await issueBadge(deps, actor, issuing(personId))).data;
    const second = (await issueBadge(deps, actor, issuing(personId))).data;

    expect(second.qrPayload).not.toBe(first.qrPayload);
    expect(floor.qrTextOf(personId)).toBe(second.qrPayload);
    const history = await historyFor(tenantId, actor, personId);
    const changes = history.items.map((item) => [item.fieldName, item.before, item.after]);
    expect(changes).toContainEqual(['state', 'active', 'revoked']);
    expect(history.items.filter((item) => item.fieldName === 'issued_at')).toHaveLength(2);
    expect(JSON.stringify(history.items)).not.toContain(second.qrPayload);
  });

  it('ACC-A02 TC2 revokes the badge a person holds and audits it', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    await issueBadge(deps, actor, issuing(personId));

    const revoked = (await revokeBadge(deps, actor, issuing(personId))).data;

    expect(revoked.userId).toBe(personId);
    expect(floor.holds(personId)).toBe(false);
    expect(floor.revokedBy).toBe('EMP-1');
    const history = await historyFor(tenantId, actor, personId);
    expect(history.items.map((item) => [item.fieldName, item.before, item.after])).toContainEqual([
      'state',
      'active',
      'revoked',
    ]);
  });

  it('ACC-A02 TC3 refuses a person of another customer as not found and issues nothing', async () => {
    const { deps, floor } = setup();
    const stranger = await seedPerson(uuidv7());
    const actor = principal(uuidv7());

    await expect(issueBadge(deps, actor, issuing(stranger))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(revokeBadge(deps, actor, issuing(stranger))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(issueBadge(deps, actor, issuing(uuidv7()))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    expect(floor.issuedCount).toBe(0);
  });

  it('#654 TC1 refuses an inactive person and a supplier user, and issues nothing', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const inactiveId = await seedInactivePerson(tenantId);
    const supplierId = await seedSupplierUser(tenantId);

    await expect(issueBadge(deps, actor, issuing(inactiveId))).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'user', message: 'Reactivate the user before issuing a badge.' }],
    });
    await expect(issueBadge(deps, actor, issuing(supplierId))).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'user', message: 'Floor badges are for staff, not supplier users.' }],
    });
    expect(floor.issuedCount).toBe(0);
  });

  it('#654 TC2 still revokes the badge of a person who is inactive now', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const inactiveId = await seedInactivePerson(tenantId);
    floor.hold(inactiveId);

    const revoked = (await revokeBadge(deps, actor, issuing(inactiveId))).data;

    expect(revoked.userId).toBe(inactiveId);
    expect(floor.holds(inactiveId)).toBe(false);
    expect(floor.revokeCount).toBe(1);
  });

  it('ACC-A02 TC4 refuses a caller without the key, and a caller outside the corporate scope', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    const without = (key: string) =>
      principal(tenantId, new Set([...everything].filter((item) => item !== key)));

    await expect(
      issueBadge(deps, without(permissionKey(badgesSave)), issuing(personId)),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      revokeBadge(deps, without(permissionKey(badgesEdit)), issuing(personId)),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    const atBranch: AdminPrincipal = {
      loginId: 'EMP-1',
      permissions: everything,
      auth: { tenantId, userId: uuidv7(), assignment: { level: 'branch', branchId: BRANCH } },
      scope: { branchIds: [BRANCH], companyIds: [] },
    };
    await expect(issueBadge(deps, atBranch, issuing(personId))).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    expect(floor.issuedCount).toBe(0);
  });

  it('ACC-A02 TC4 refuses every badge route when the host passes no floor port', async () => {
    const withoutFloor = hostDeps();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    const actor = principal(tenantId);

    await expect(issueBadge(withoutFloor, actor, issuing(personId))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(revokeBadge(withoutFloor, actor, issuing(personId))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
  });

  it('ACC-A02 TC5 answers a repeated command id with the stored badge and makes no second one', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const body = issuing(personId);
    const first = (await issueBadge(deps, actor, body)).data;
    const repeat = (await issueBadge(deps, actor, body)).data;

    expect(repeat).toEqual({ ...first, qrPayload: null });
    expect(floor.issuedCount).toBe(1);
    await expect(
      issueBadge(deps, actor, { ...body, userId: await seedPerson(tenantId) }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(floor.issuedCount).toBe(1);
  });

  it('ACC-A02 TC5 revokes a repeated revoke command once', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    await issueBadge(deps, actor, issuing(personId));
    const body = issuing(personId);
    const first = await revokeBadge(deps, actor, body);
    const repeat = await revokeBadge(deps, actor, body);

    expect(repeat).toEqual(first);
    expect(floor.revokeCount).toBe(1);
  });

  it('ACC-A02 TC5 refuses a second revoke with a new command id as not found, with no false audit row', async () => {
    const { deps } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    await expect(revokeBadge(deps, actor, issuing(personId))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await issueBadge(deps, actor, issuing(personId));
    await revokeBadge(deps, actor, issuing(personId));

    await expect(revokeBadge(deps, actor, issuing(personId))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    const history = await historyFor(tenantId, actor, personId);
    expect(history.items.filter((item) => item.fieldName === 'state')).toHaveLength(2);
  });

  it('ACC-A02 TC2 treats a badge IAM ended on its own as no badge: nothing to revoke, and a new issue replaces nothing', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    await issueBadge(deps, actor, issuing(personId));
    floor.expireOutsideCommands(personId);

    await expect(revokeBadge(deps, actor, issuing(personId))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await issueBadge(deps, actor, issuing(personId));
    const history = await historyFor(tenantId, actor, personId);
    expect(history.items.filter((item) => item.after === 'revoked')).toHaveLength(0);
  });

  it('ACC-A02 TC5 issues again after a revoke without writing a revoke row for the issue', async () => {
    const { deps } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    await issueBadge(deps, actor, issuing(personId));
    await revokeBadge(deps, actor, issuing(personId));
    await issueBadge(deps, actor, issuing(personId));

    const history = await historyFor(tenantId, actor, personId);
    const revokes = history.items.filter(
      (item) => item.fieldName === 'state' && item.after === 'revoked',
    );
    expect(revokes).toHaveLength(1);
  });

  it('ACC-A02 TC5 revokes the new badge when the issue fails after IAM made it', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    floor.breakNextIssue();

    await expect(issueBadge(deps, principal(tenantId), issuing(personId))).rejects.toThrow(
      RangeError,
    );

    expect(floor.issuedCount).toBe(1);
    expect(floor.holds(personId)).toBe(false);
    expect(reports).toEqual([]);
  });

  it('ACC-A02 TC5 reports a surplus badge that could not be revoked, and keeps the original error', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    floor.breakNextIssue();
    floor.failNextRevoke(new Error('IAM is down'));

    const failure = await issueBadge(deps, principal(tenantId), issuing(personId)).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(RangeError);
    expect(String(failure)).not.toContain('IAM is down');
    expect(floor.holds(personId)).toBe(true);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('IAM is down');
    expect(reports[0]).toContain('could not be saved (');
    expect(reports[0]).not.toContain(floor.qrTextOf(personId));
  });

  it('ACC-A02 TC5 answers the stored badge and leaves the winner badge live when another call with the command id issues second', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const body = issuing(personId);
    const won: { qrPayload?: string | null } = {};
    floor.onNextIssueMade(async () => {
      won.qrPayload = (await issueBadge(deps, actor, body)).data.qrPayload;
    });

    const answer = (await issueBadge(deps, actor, body)).data;

    expect(won.qrPayload).toBeTruthy();
    expect(answer.qrPayload).toBeNull();
    expect(floor.issuedCount).toBe(2);
    expect(floor.holds(personId)).toBe(true);
    expect(floor.qrTextOf(personId)).toBe(won.qrPayload);
    expect(reports).toEqual([]);
  });

  it('ACC-A02 TC5 answers the stored badge when the winner is found and the surplus revoke fails', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const body = issuing(personId);
    floor.onNextIssueMade(async () => {
      await issueBadge(deps, actor, body);
      floor.failNextRevoke(new Error('IAM is down'));
    });

    const answer = (await issueBadge(deps, actor, body)).data;

    expect(answer.qrPayload).toBeNull();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('IAM is down');
    expect(floor.holds(personId)).toBe(true);
  });

  it('ACC-A02 TC5 leaves a later badge live when a failed issue is undone', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const later: { qrPayload?: string | null } = {};
    floor.breakNextIssue();
    floor.onNextIssueMade(async () => {
      later.qrPayload = (await issueBadge(deps, actor, issuing(personId))).data.qrPayload;
    });

    await expect(issueBadge(deps, actor, issuing(personId))).rejects.toThrow(RangeError);

    expect(floor.qrTextOf(personId)).toBe(later.qrPayload);
    expect(reports).toEqual([]);
  });

  it('ACC-A02 TC5 reports that a failed second issue left the person with no badge, without any QR text', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const first = (await issueBadge(deps, actor, issuing(personId))).data;
    floor.breakNextIssue();

    await expect(issueBadge(deps, actor, issuing(personId))).rejects.toThrow(RangeError);

    expect(floor.holds(personId)).toBe(false);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('hold none');
    expect(reports[0]).not.toContain(first.qrPayload ?? 'no-qr-text');
    const history = await historyFor(tenantId, actor, personId);
    expect(history.items.filter((item) => item.after === 'revoked')).toHaveLength(0);
  });

  it('ACC-A02 refuses unknown fields, a missing command id and a person that is not an id', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);

    await expect(issueBadge(deps, actor, { ...issuing(personId), tenantId })).rejects.toMatchObject(
      { code: 'WRITE-001' },
    );
    await expect(issueBadge(deps, actor, { userId: personId })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'commandId' }],
    });
    await expect(issueBadge(deps, actor, issuing('not-an-id'))).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    await expect(revokeBadge(deps, actor, { userId: personId })).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    expect(floor.issuedCount).toBe(0);
  });

  const hostDeps = (): AdminDeps => hostDepsWithoutFloor(database.app, catalogue, resolver);

  function setup(): { deps: AdminDeps; floor: FakeFloor; reports: string[] } {
    const floor = new FakeFloor();
    const reports: string[] = [];
    const report = (message: string) => reports.push(message);
    return { deps: { ...hostDeps(), floor, report }, floor, reports };
  }

  async function seedPerson(tenantId: string): Promise<string> {
    const userId = uuidv7();
    await withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      (tx) => insertUser(tx, { tenantId, userId, loginId: `P-${userId}`, displayName: 'Person' }),
    );
    return userId;
  }

  async function seedInactivePerson(tenantId: string): Promise<string> {
    const userId = uuidv7();
    await withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      (tx) => insertUser(tx, { tenantId, userId, loginId: `GONE-${userId}`, active: false }),
    );
    return userId;
  }

  async function seedSupplierUser(tenantId: string): Promise<string> {
    const userId = uuidv7();
    await withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      (tx) =>
        insertAdminUser(tx, {
          id: userId,
          employeeCode: `SUP-${userId}`,
          email: null,
          displayName: 'Supplier user',
          userKind: 'supplier',
          partyId: uuidv7(),
          stamp: { tenantId, actorId: userId, at: new Date(), version: 1 },
        }),
    );
    return userId;
  }

  const receiptResult = (tenantId: string, commandId: string) =>
    readReceiptResult(database.app, resolver, { tenantId, commandId });

  const principal = (tenantId: string, granted: ReadonlySet<string> = everything) =>
    corporateAdministrator(tenantId, granted, BRANCH);

  const historyFor = (tenantId: string, actor: AdminPrincipal, personId: string) =>
    readHistory(database.app, resolver, { tenantId, actor, entity: 'badge', entityId: personId });
});

function issuing(userId: string) {
  return { commandId: uuidv7(), userId };
}

/** IAM's badge store, in memory: one live badge per person, a new one replaces it. */
class FakeFloor implements FloorDirectory {
  private readonly live = new Map<
    string,
    { badgeId: string; qrPayload: string; issuedAt: Date; expiresAt: Date | null }
  >();
  issuedBy: string | null = null;
  revokedBy: string | null = null;
  issuedCount = 0;
  revokeCount = 0;
  private revokeFailure: Error | null = null;
  private afterIssue: (() => Promise<void>) | null = null;
  private brokenIssue = false;

  failNextRevoke(error: Error): void {
    this.revokeFailure = error;
  }

  /** The next badge carries an issue time that no audit row can hold. */
  breakNextIssue(): void {
    this.brokenIssue = true;
  }

  /** Runs once, inside the next issue, after IAM made the badge and before it answers. */
  onNextIssueMade(run: () => Promise<void>): void {
    this.afterIssue = run;
  }

  qrTextOf(userId: string): string {
    return this.live.get(userId)?.qrPayload ?? '';
  }

  /** IAM ends the badge itself, for example when it expires. */
  expireOutsideCommands(userId: string): void {
    this.live.delete(userId);
  }

  holds(userId: string): boolean {
    return this.live.has(userId);
  }

  /** Puts a live badge on a person without an issue call, for a test that starts from a held badge. */
  hold(userId: string): void {
    this.live.set(userId, {
      badgeId: uuidv7(),
      qrPayload: `badge-${uuidv7()}`,
      issuedAt: new Date(FIRST_ISSUE_TIME),
      expiresAt: null,
    });
  }

  readBadge(input: {
    organizationId: string;
    userId: string;
  }): Promise<{ badgeId: string; issuedAt: Date; expiresAt: Date | null } | null> {
    const badge = this.live.get(input.userId);
    return Promise.resolve(
      badge
        ? { badgeId: badge.badgeId, issuedAt: badge.issuedAt, expiresAt: badge.expiresAt }
        : null,
    );
  }

  async issueBadge(input: {
    organizationId: string;
    userId: string;
    issuedBy: string;
  }): Promise<IssuedFloorBadge> {
    this.issuedBy = input.issuedBy;
    this.issuedCount += 1;
    const issuedAt = this.brokenIssue
      ? new Date(Number.NaN)
      : new Date(FIRST_ISSUE_TIME + this.issuedCount * ONE_MINUTE);
    this.brokenIssue = false;
    const badge = {
      badgeId: uuidv7(),
      userId: input.userId,
      issuedAt,
      expiresAt: new Date(FIRST_ISSUE_TIME + this.issuedCount * ONE_MINUTE + LIFETIME),
      qrPayload: `badge-${uuidv7()}`,
    };
    this.live.set(input.userId, badge);
    const after = this.afterIssue;
    this.afterIssue = null;
    await after?.();
    return { ...badge };
  }

  revokeBadge(input: {
    organizationId: string;
    badgeId: string;
    revokedBy: string;
  }): Promise<'revoked' | 'not-live'> {
    if (this.revokeFailure) {
      const failure = this.revokeFailure;
      this.revokeFailure = null;
      return Promise.reject(failure);
    }
    const holder = [...this.live.entries()].find(([, badge]) => badge.badgeId === input.badgeId);
    if (!holder) {
      return Promise.resolve('not-live');
    }
    this.revokeCount += 1;
    this.revokedBy = input.revokedBy;
    this.live.delete(holder[0]);
    return Promise.resolve('revoked');
  }

  enrolDevice(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  listDevices(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  revokeDevice(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  issuePin(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  readPinState(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
}
