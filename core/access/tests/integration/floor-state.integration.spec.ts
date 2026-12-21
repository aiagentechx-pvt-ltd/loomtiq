import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import type { PinState } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import { readPersonFloorState } from '../../application/floor-state';
import type { FloorDirectory } from '../../application/identity';
import { badgesSave, permissions, pinsSave } from '../../domain/permissions';
import {
  corporateAdministrator,
  hostDepsWithoutFloor,
  seedPerson as seedPersonOf,
  singleBranchResolver,
} from './floor-test-support';

const database = useTestDatabase();

const BRANCH = uuidv7();
const ISSUED_AT = '2026-12-17T08:00:00.000Z';
const EXPIRES_AT = '2027-01-16T08:00:00.000Z';
const QR_TEXT = 'badge-qr-secret-text';

describe('a person floor state (ACC-Q01)', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const resolver = singleBranchResolver(BRANCH);
  const everything = new Set(permissions.map((item) => permissionKey(item)));
  const withOnly = (key: string) => new Set([key]);

  beforeEach(async () => {
    await database.reset();
  });

  it('ACC-Q01 TC1 answers the live badge and a PIN that must be changed', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    floor.hold(personId, { badge: true, pin: 'must-change' });

    const answer = await readPersonFloorState(deps, principal(tenantId), personId);

    expect(answer.data).toEqual({
      badge: { userId: personId, issuedAt: ISSUED_AT, expiresAt: EXPIRES_AT },
      pin: 'must-change',
    });
  });

  it('ACC-Q01 TC1 lets the PIN key alone read, and the badge key alone read', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    floor.hold(personId, { badge: false, pin: 'set' });

    const byPinKey = principal(tenantId, withOnly(permissionKey(pinsSave)));
    const byBadgeKey = principal(tenantId, withOnly(permissionKey(badgesSave)));

    expect((await readPersonFloorState(deps, byPinKey, personId)).data).toEqual({
      badge: null,
      pin: 'set',
    });
    expect((await readPersonFloorState(deps, byBadgeKey, personId)).data).toEqual({
      badge: null,
      pin: 'set',
    });
  });

  it('ACC-Q01 TC2 answers no badge and no PIN for a person who holds neither', async () => {
    const { deps } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);

    const answer = await readPersonFloorState(deps, principal(tenantId), personId);

    expect(answer.data).toEqual({ badge: null, pin: 'none' });
  });

  it('ACC-Q01 TC3 answers not found for a person of another customer and for an unknown one', async () => {
    const { deps, floor } = setup();
    const stranger = await seedPerson(uuidv7());
    floor.hold(stranger, { badge: true, pin: 'set' });
    const actor = principal(uuidv7());

    await expect(readPersonFloorState(deps, actor, stranger)).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    await expect(readPersonFloorState(deps, actor, uuidv7())).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    expect(floor.readCount).toBe(0);
  });

  it('ACC-Q01 TC4 refuses a caller with neither key, one at branch scope, a host with no floor port, and a bad id', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    const neither = principal(
      tenantId,
      new Set(
        [...everything].filter(
          (key) => key !== permissionKey(badgesSave) && key !== permissionKey(pinsSave),
        ),
      ),
    );
    const atBranch: AdminPrincipal = {
      loginId: 'EMP-1',
      permissions: everything,
      auth: { tenantId, userId: uuidv7(), assignment: { level: 'branch', branchId: BRANCH } },
      scope: { branchIds: [BRANCH], companyIds: [] },
    };

    await expect(readPersonFloorState(deps, neither, personId)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(readPersonFloorState(deps, atBranch, personId)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(
      readPersonFloorState(hostDeps(), principal(tenantId), personId),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    await expect(
      readPersonFloorState(deps, principal(tenantId), 'not-an-id'),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(floor.readCount).toBe(0);
  });

  it('ACC-Q01 TC5 never answers the QR text', async () => {
    const { deps, floor } = setup();
    const tenantId = uuidv7();
    const personId = await seedPerson(tenantId);
    floor.hold(personId, { badge: true, pin: 'must-change' });

    const answer = await readPersonFloorState(deps, principal(tenantId), personId);

    expect(JSON.stringify(answer)).not.toContain(QR_TEXT);
    expect(Object.keys(answer.data.badge ?? {}).sort()).toEqual([
      'expiresAt',
      'issuedAt',
      'userId',
    ]);
  });

  const hostDeps = (): AdminDeps => hostDepsWithoutFloor(database.app, catalogue, resolver);

  function setup() {
    const floor = new FakeFloor();
    const deps: AdminDeps = { ...hostDeps(), floor };
    return { deps, floor };
  }

  const seedPerson = (tenantId: string) => seedPersonOf(database.app, resolver, tenantId);

  const principal = (tenantId: string, granted: ReadonlySet<string> = everything) =>
    corporateAdministrator(tenantId, granted, BRANCH);
});

const notUsed = () => Promise.reject(new Error('not used'));

/**
 * IAM's floor state, in memory. The badge it holds keeps its QR text, as IAM's record does, so a
 * read that leaked it would show.
 */
class FakeFloor implements FloorDirectory {
  private readonly badges = new Set<string>();
  private readonly pins = new Map<string, PinState>();
  readCount = 0;

  hold(userId: string, state: { badge: boolean; pin: PinState }): void {
    if (state.badge) {
      this.badges.add(userId);
    }
    this.pins.set(userId, state.pin);
  }

  readBadge(input: { organizationId: string; userId: string }) {
    this.readCount += 1;
    if (!this.badges.has(input.userId)) {
      return Promise.resolve(null);
    }
    const held = {
      badgeId: uuidv7(),
      issuedAt: new Date(ISSUED_AT),
      expiresAt: new Date(EXPIRES_AT),
      qrPayload: QR_TEXT,
    };
    return Promise.resolve(held);
  }

  readPinState(input: { organizationId: string; userId: string }): Promise<PinState> {
    this.readCount += 1;
    return Promise.resolve(this.pins.get(input.userId) ?? 'none');
  }

  enrolDevice = notUsed;
  listDevices = notUsed;
  revokeDevice = notUsed;
  issueBadge = notUsed;
  revokeBadge = notUsed;
  issuePin = notUsed;
}
