import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { insertAdminUser, insertUser } from '../../infra/repository';
import { useTestDatabase } from '@loomtiq/testing';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import type { FloorDirectory, IssuedFloorPin } from '../../application/identity';
import { issuePin } from '../../application/pins';
import { permissions, pinsSave } from '../../domain/permissions';
import {
  corporateAdministrator,
  hostDepsWithoutFloor,
  readHistory,
  readReceiptResult,
  seedPerson as seedPersonOf,
  singleBranchResolver,
} from './floor-test-support';

const database = useTestDatabase();

const BRANCH = uuidv7();
const PIN_EXPIRY = '2026-12-20T08:00:00.000Z';
const CHECK_METHOD = 'Employee card and a date of birth';

describe('floor PINs (ACC-A03)', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const resolver = singleBranchResolver(BRANCH);
  const everything = new Set(permissions.map((item) => permissionKey(item)));

  beforeEach(async () => {
    await database.reset();
  });

  it('ACC-A03 TC1 answers the PIN once and audits the person, the check method and the time, never the PIN', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const body = issuing(personId);

    const issued = (await issuePin(deps, actor, body)).data;

    const pin = floor.pinOf(personId);
    expect(issued).toMatchObject({ userId: personId, expiresAt: PIN_EXPIRY, temporaryPin: pin });
    expect(pin).toMatch(/^\d{6}$/);
    const history = await historyFor(tenantId, actor, personId);
    const changes = history.items.map((item) => [item.fieldName, item.before, item.after]);
    expect(changes).toEqual(
      expect.arrayContaining([
        ['user_id', null, personId],
        ['check_method', null, CHECK_METHOD],
        ['checked_by', null, 'EMP-1'],
        ['checked_at', null, issued.issuedAt],
        ['expires_at', null, PIN_EXPIRY],
      ]),
    );
    expect(JSON.stringify(history.items)).not.toContain(pin);
    expect(JSON.stringify(await receiptResult(tenantId, body.commandId))).not.toContain(pin);
    expect(floor.issuedBy).toBe('EMP-1');
  });

  it('ACC-A03 TC2 refuses a request with no identity check and issues nothing', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const withoutCheck = { commandId: uuidv7(), userId: personId };

    await expect(issuePin(deps, actor, withoutCheck)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'identityCheck' }],
    });
    await expect(
      issuePin(deps, actor, { ...issuing(personId), identityCheck: { method: '  ' } }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
    expect(floor.issuedCount).toBe(0);
  });

  it('ACC-A03 TC2 refuses an inactive person and a supplier user, and issues nothing', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const inactiveId = uuidv7();
    await withScopedTransaction(
      database.app,
      { tenantId, userId: inactiveId, assignment: { level: 'corporate' } },
      resolver,
      (tx) => insertUser(tx, { tenantId, userId: inactiveId, loginId: 'GONE-1', active: false }),
    );
    const supplierId = uuidv7();
    await withScopedTransaction(
      database.app,
      { tenantId, userId: supplierId, assignment: { level: 'corporate' } },
      resolver,
      (tx) =>
        insertAdminUser(tx, {
          id: supplierId,
          employeeCode: 'SUP-1',
          email: null,
          displayName: 'Supplier user',
          userKind: 'supplier',
          partyId: uuidv7(),
          stamp: { tenantId, actorId: supplierId, at: new Date(), version: 1 },
        }),
    );

    await expect(issuePin(deps, actor, issuing(inactiveId))).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'user', message: 'Reactivate the user before issuing a PIN.' }],
    });
    await expect(issuePin(deps, actor, issuing(supplierId))).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'user', message: 'Floor PINs are for staff, not supplier users.' }],
    });
    expect(floor.issuedCount).toBe(0);
  });

  it('ACC-A03 TC3 refuses a person of another customer as not found and issues nothing', async () => {
    const { deps, floor } = setup();
    const stranger = await seedPerson(uuidv7());
    const actor = principal(uuidv7());

    await expect(issuePin(deps, actor, issuing(stranger))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(issuePin(deps, actor, issuing(uuidv7()))).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    expect(floor.issuedCount).toBe(0);
  });

  it('ACC-A03 TC3 refuses a caller without the key, one outside the corporate scope, and a host with no floor port', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    const without = principal(
      tenantId,
      new Set([...everything].filter((item) => item !== permissionKey(pinsSave))),
    );
    const atBranch: AdminPrincipal = {
      loginId: 'EMP-1',
      permissions: everything,
      auth: { tenantId, userId: uuidv7(), assignment: { level: 'branch', branchId: BRANCH } },
      scope: { branchIds: [BRANCH], companyIds: [] },
    };

    await expect(issuePin(deps, without, issuing(personId))).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(issuePin(deps, atBranch, issuing(personId))).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(
      issuePin(hostDeps(), principal(tenantId), issuing(personId)),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(floor.issuedCount).toBe(0);
  });

  it('ACC-A03 TC4 answers a repeated command id with the stored record and no PIN, and issues no second PIN', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const body = issuing(personId);
    const first = (await issuePin(deps, actor, body)).data;
    const pin = floor.pinOf(personId);

    const repeat = (await issuePin(deps, actor, body)).data;

    expect(repeat).toEqual({ ...first, temporaryPin: null });
    expect(floor.issuedCount).toBe(1);
    expect(floor.pinOf(personId)).toBe(pin);
    const history = await historyFor(tenantId, actor, personId);
    expect(history.items.filter((item) => item.fieldName === 'check_method')).toHaveLength(1);
  });

  it('ACC-A03 TC5 fails a different body with the same command id as idempotency_conflict', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const body = issuing(personId);
    await issuePin(deps, actor, body);

    await expect(
      issuePin(deps, actor, { ...body, userId: await seedPerson(tenantId) }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    await expect(
      issuePin(deps, actor, { ...body, identityCheck: { method: 'Another check' } }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(floor.issuedCount).toBe(1);
  });

  it('ACC-A03 TC4 lets two issues with different command ids both succeed, audits both and keeps only the last PIN', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);

    const first = (await issuePin(deps, actor, issuing(personId))).data;
    const second = (await issuePin(deps, actor, issuing(personId))).data;

    expect(first.temporaryPin).not.toBe(second.temporaryPin);
    expect(floor.accepts(personId, first.temporaryPin ?? '')).toBe(false);
    expect(floor.accepts(personId, second.temporaryPin ?? '')).toBe(true);
    const history = await historyFor(tenantId, actor, personId);
    expect(history.items.filter((item) => item.fieldName === 'checked_at')).toHaveLength(2);
  });

  it('ACC-A03 TC4 answers no PIN and reports when another call with the command id committed first', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);
    const body = issuing(personId);
    const won: { temporaryPin?: string | null } = {};
    floor.onNextIssueMade(async () => {
      won.temporaryPin = (await issuePin(deps, actor, body)).data.temporaryPin;
    });

    const answer = (await issuePin(deps, actor, body)).data;

    expect(won.temporaryPin).toBeTruthy();
    expect(answer.temporaryPin).toBeNull();
    expect(floor.issuedCount).toBe(2);
    expect(reports).toHaveLength(1);
    expect(reports[0]).not.toContain(floor.pinOf(personId));
  });

  it('ACC-A03 TC4 reports a PIN that IAM made and the audit could not keep, with the person and the reason but not the PIN', async () => {
    const { deps, floor, reports } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    floor.breakNextExpiry();

    await expect(issuePin(deps, principal(tenantId), issuing(personId))).rejects.toThrow(
      RangeError,
    );

    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain(personId);
    expect(reports[0]).toContain('could not be saved (');
    expect(reports[0]).not.toContain(floor.pinOf(personId));
  });

  it('ACC-A03 refuses unknown fields and a person that is not an id', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const personId = await seedPerson(tenantId);

    await expect(issuePin(deps, actor, { ...issuing(personId), tenantId })).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    await expect(issuePin(deps, actor, issuing('not-an-id'))).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    expect(floor.issuedCount).toBe(0);
  });

  const hostDeps = (): AdminDeps => hostDepsWithoutFloor(database.app, catalogue, resolver);

  function setup() {
    const floor = new FakeFloor();
    const reports: string[] = [];
    const deps: AdminDeps = { ...hostDeps(), floor, report: (message) => reports.push(message) };
    return { deps, floor, reports };
  }

  const seedPerson = (tenantId: string) => seedPersonOf(database.app, resolver, tenantId);

  const receiptResult = (tenantId: string, commandId: string) =>
    readReceiptResult(database.app, resolver, { tenantId, commandId });

  const principal = (tenantId: string, granted: ReadonlySet<string> = everything) =>
    corporateAdministrator(tenantId, granted, BRANCH);

  const historyFor = (tenantId: string, actor: AdminPrincipal, personId: string) =>
    readHistory(database.app, resolver, {
      tenantId,
      actor,
      entity: 'pin_issue',
      entityId: personId,
    });
});

function issuing(userId: string) {
  return { commandId: uuidv7(), userId, identityCheck: { method: CHECK_METHOD } };
}

/** IAM's PIN store, in memory: one PIN per person, a new one replaces it. */
class FakeFloor implements FloorDirectory {
  private readonly pins = new Map<string, string>();
  issuedBy: string | null = null;
  issuedCount = 0;
  private afterIssue: (() => Promise<void>) | null = null;
  private brokenExpiry = false;

  /** The next PIN carries an expiry that no audit row can hold. */
  breakNextExpiry(): void {
    this.brokenExpiry = true;
  }

  /** Runs once, inside the next issue, after IAM made the PIN and before it answers. */
  onNextIssueMade(run: () => Promise<void>): void {
    this.afterIssue = run;
  }

  pinOf(userId: string): string {
    return this.pins.get(userId) ?? '';
  }

  accepts(userId: string, pin: string): boolean {
    return this.pins.get(userId) === pin;
  }

  async issuePin(input: {
    organizationId: string;
    userId: string;
    issuedBy: string;
  }): Promise<IssuedFloorPin> {
    this.issuedBy = input.issuedBy;
    this.issuedCount += 1;
    const temporaryPin = String(100_000 + this.issuedCount * 7_919).padStart(6, '0');
    this.pins.set(input.userId, temporaryPin);
    const after = this.afterIssue;
    this.afterIssue = null;
    await after?.();
    const expiresAt = new Date(this.brokenExpiry ? Number.NaN : PIN_EXPIRY);
    this.brokenExpiry = false;
    return { temporaryPin, expiresAt };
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

  readBadge(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  issueBadge(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  revokeBadge(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  readPinState(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
}
