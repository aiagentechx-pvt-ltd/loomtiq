import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { enrolDevice, revokeDevice } from './floor-device.js';
import { isRecentOnDevice, listRecent, noteRecent } from './floor-recent.js';
import { openIntegrationDatabase } from './integration-database.js';
import { floorRecent, login, organization, user } from './schema.js';

const MINUTE_MS = 60 * 1000;

describe('recent people on a device (integration)', () => {
  let db: IamDatabase;
  let close: () => Promise<void>;
  let orgA: string;
  let orgB: string;

  async function makeOrganization(): Promise<string> {
    const id = randomUUID();
    await db
      .insert(organization)
      .values({ id, name: `Recent ${id}`, slug: `recent-${id}`, createdAt: new Date() });
    return id;
  }

  async function makePerson(organizationId: string, name: string): Promise<string> {
    const id = randomUUID();
    await db.insert(user).values({ id, name, email: `${id}@recent.invalid` });
    await db
      .insert(login)
      .values({ userId: id, organizationId, loginId: `EMP-${id}`, loginKey: `emp-${id}` });
    return id;
  }

  async function makeDevice(organizationId: string): Promise<string> {
    const { device } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    return device.id;
  }

  const note = (deviceId: string, userId: string, organizationId = orgA) =>
    noteRecent(db, { organizationId, deviceId, userId });

  const list = (deviceId: string, limit = 10, organizationId = orgA) =>
    listRecent(db, { organizationId, deviceId, limit });

  /** Moves a person's sign-in to a known time, so the order does not depend on the clock. */
  const signedInAt = (deviceId: string, userId: string, minutesAgo: number) =>
    db
      .update(floorRecent)
      .set({ lastSignedInAt: new Date(Date.now() - minutesAgo * MINUTE_MS) })
      .where(and(eq(floorRecent.deviceId, deviceId), eq(floorRecent.userId, userId)));

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
  });

  beforeEach(async () => {
    orgA = await makeOrganization();
    orgB = await makeOrganization();
  });

  // Only the organisations this test created. The cascade removes their devices and logins.
  afterEach(async () => {
    await db.delete(organization).where(inArray(organization.id, [orgA, orgB]));
  });

  afterAll(() => close());

  it('IAM-D06 TC1 lists three people newest first, limited by limit', async () => {
    const deviceId = await makeDevice(orgA);
    const first = await makePerson(orgA, 'Asha Rao');
    const second = await makePerson(orgA, 'Bala');
    const third = await makePerson(orgA, 'Chitra Devi');
    for (const [userId, minutesAgo] of [
      [first, 30],
      [second, 20],
      [third, 10],
    ] as const) {
      expect(await note(deviceId, userId)).toBe(true);
      await signedInAt(deviceId, userId, minutesAgo);
    }
    expect(await list(deviceId)).toEqual([
      { userId: third, displayName: 'Chitra Devi', initials: 'CD' },
      { userId: second, displayName: 'Bala', initials: 'B' },
      { userId: first, displayName: 'Asha Rao', initials: 'AR' },
    ]);
    expect((await list(deviceId, 2)).map((person) => person.userId)).toEqual([third, second]);
  });

  it('IAM-D06 TC2 lists a person who signed in twice once, at the front', async () => {
    const deviceId = await makeDevice(orgA);
    const first = await makePerson(orgA, 'Asha');
    const second = await makePerson(orgA, 'Bala');
    await note(deviceId, first);
    await note(deviceId, second);
    await signedInAt(deviceId, first, 20);
    await signedInAt(deviceId, second, 10);
    expect((await list(deviceId)).map((person) => person.userId)).toEqual([second, first]);
    await note(deviceId, first);
    expect((await list(deviceId)).map((person) => person.userId)).toEqual([first, second]);
    const rows = await db.select().from(floorRecent).where(eq(floorRecent.deviceId, deviceId));
    expect(rows).toHaveLength(2);
  });

  it('IAM-D06 TC3 does not list a disabled login, and lists it again when enabled', async () => {
    const deviceId = await makeDevice(orgA);
    const active = await makePerson(orgA, 'Asha');
    const disabled = await makePerson(orgA, 'Bala');
    await note(deviceId, active);
    await note(deviceId, disabled);
    await db.update(login).set({ disabledAt: new Date() }).where(eq(login.userId, disabled));
    expect((await list(deviceId)).map((person) => person.userId)).toEqual([active]);
    await db.update(login).set({ disabledAt: null }).where(eq(login.userId, disabled));
    expect(await list(deviceId)).toHaveLength(2);
  });

  it('IAM-D06 TC4 does not list the people of another device', async () => {
    const deviceId = await makeDevice(orgA);
    const otherDeviceId = await makeDevice(orgA);
    const here = await makePerson(orgA, 'Asha');
    const there = await makePerson(orgA, 'Bala');
    await note(deviceId, here);
    await note(otherDeviceId, there);
    expect((await list(deviceId)).map((person) => person.userId)).toEqual([here]);
    expect((await list(otherDeviceId)).map((person) => person.userId)).toEqual([there]);
  });

  it('IAM-D06 TC4 reads nothing for a device of another organisation', async () => {
    const deviceId = await makeDevice(orgA);
    const person = await makePerson(orgA, 'Asha');
    await note(deviceId, person);
    expect(await list(deviceId, 10, orgB)).toEqual([]);
    expect(
      await isRecentOnDevice(db, { organizationId: orgB, deviceId, userId: person, window: 2 }),
    ).toBe(false);
    expect(
      await isRecentOnDevice(db, { organizationId: orgA, deviceId, userId: person, window: 2 }),
    ).toBe(true);
  });

  it('IAM-D06 TC6 lists nobody for a revoked device and notes nobody on it', async () => {
    const deviceId = await makeDevice(orgA);
    const person = await makePerson(orgA, 'Asha');
    await note(deviceId, person);
    expect(await list(deviceId)).toHaveLength(1);
    expect(
      await revokeDevice(db, {
        organizationId: orgA,
        id: deviceId,
        expectedVersion: 1,
        revokedBy: 'admin-1',
      }),
    ).not.toBe('conflict');
    expect(await list(deviceId)).toEqual([]);
    const other = await makePerson(orgA, 'Bala');
    expect(await note(deviceId, other)).toBe(false);
  });

  it('IAM-D06 notes only people and devices of the same organisation', async () => {
    const deviceId = await makeDevice(orgA);
    const outsider = await makePerson(orgB, 'Bala');
    expect(await note(deviceId, outsider)).toBe(false);
    expect(await note(deviceId, outsider, orgB)).toBe(false);
    expect(await note(deviceId, randomUUID())).toBe(false);
    expect(await db.select().from(floorRecent).where(eq(floorRecent.deviceId, deviceId))).toEqual(
      [],
    );
  });
});
