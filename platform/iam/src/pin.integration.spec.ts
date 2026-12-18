import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { openIntegrationDatabase } from './integration-database.js';
import { checkCredential } from './password-hash.js';
import { assertPinLength, issuePin, PinError, readPinState } from './pin.js';
import { resolvePolicy, savePolicyLevel } from './policy.js';
import { login, organization, pinCredential, user } from './schema.js';

describe('PIN storage (integration)', () => {
  let db: IamDatabase;
  let close: () => Promise<void>;
  let orgA: string;
  let orgB: string;

  /** A person with a login in the organisation. */
  async function makePerson(organizationId: string): Promise<string> {
    const userId = randomUUID();
    await db.insert(user).values({ id: userId, name: 'Asha', email: `${userId}@pin.invalid` });
    await db.insert(login).values({
      userId,
      organizationId,
      loginId: `PIN-${userId}`,
      loginKey: `pin-${userId}`,
    });
    return userId;
  }

  const issue = (organizationId: string, userId: string) =>
    issuePin(db, { organizationId, userId, issuedBy: 'admin-1' });

  const storedRow = async (userId: string) => {
    const [row] = await db.select().from(pinCredential).where(eq(pinCredential.userId, userId));
    return row;
  };

  const accepts = async (userId: string, pin: string) =>
    checkCredential({
      stored: (await storedRow(userId))?.hash ?? null,
      password: pin,
      skip: false,
    });

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
  });

  beforeEach(async () => {
    [orgA, orgB] = [randomUUID(), randomUUID()];
    await db.insert(organization).values(
      [orgA, orgB].map((id) => ({
        id,
        name: `Pin ${id}`,
        slug: `pin-${id}`,
        createdAt: new Date(),
      })),
    );
  });

  // Only the organisations this test created. The cascade removes their logins and PINs.
  afterEach(async () => {
    await Promise.all(
      [orgA, orgB].map((id) => db.delete(organization).where(eq(organization.id, id))),
    );
  });

  afterAll(() => close());

  it('IAM-D04 TC1 returns the PIN once at the policy length and stores only its hash', async () => {
    const userId = await makePerson(orgA);
    expect(await readPinState(db, { organizationId: orgA, userId })).toBe('none');
    const issued = await issue(orgA, userId);
    expect(issued.temporaryPin).toMatch(/^\d{4}$/);
    const row = await storedRow(userId);
    expect(row?.hash.startsWith('scrypt$')).toBe(true);
    expect(Object.values(row ?? {})).not.toContain(issued.temporaryPin);
    expect(row?.issuedBy).toBe('admin-1');
    expect(row?.mustChange).toBe(true);
    const { values } = await resolvePolicy(db, orgA, 'mobile');
    expect(issued.expiresAt.getTime()).toBe(
      (row?.issuedAt.getTime() ?? 0) + values.password.temporaryHours * 60 * 60 * 1000,
    );
    expect(row?.expiresAt?.getTime()).toBe(issued.expiresAt.getTime());
    expect(await accepts(userId, issued.temporaryPin)).toBe(true);
    expect(await readPinState(db, { organizationId: orgA, userId })).toBe('must-change');
  });

  it('IAM-D04 TC2 takes the length from the mobile level of the policy', async () => {
    const userId = await makePerson(orgA);
    await savePolicyLevel(db, {
      organizationId: orgA,
      application: 'mobile',
      patch: { 'pin.length': 6 },
      expectedVersion: 0,
      updatedBy: 'admin-1',
    });
    expect((await issue(orgA, userId)).temporaryPin).toMatch(/^\d{6}$/);
    await expect(assertPinLength(db, { organizationId: orgA, pin: '1234' })).rejects.toBeInstanceOf(
      PinError,
    );
    await expect(
      assertPinLength(db, { organizationId: orgA, pin: '123456' }),
    ).resolves.toBeUndefined();
    await expect(
      assertPinLength(db, { organizationId: orgA, pin: '12345a' }),
    ).rejects.toBeInstanceOf(PinError);
  });

  it('#659 TC6 saves the temporary-hours value at the mobile level, and a PIN issue uses it for its expiry', async () => {
    const userId = await makePerson(orgA);
    const saved = await savePolicyLevel(db, {
      organizationId: orgA,
      application: 'mobile',
      patch: { 'password.temporaryHours': 2 },
      expectedVersion: 0,
      updatedBy: 'admin-1',
    });
    expect(saved).not.toBe('conflict');
    const issued = await issue(orgA, userId);
    const row = await storedRow(userId);
    expect(issued.expiresAt.getTime()).toBe((row?.issuedAt.getTime() ?? 0) + 2 * 60 * 60 * 1000);
  });

  it('IAM-D04 TC3 stops the old PIN and sets must-change when a new one is issued', async () => {
    const userId = await makePerson(orgA);
    const first = await issue(orgA, userId);
    await db
      .update(pinCredential)
      .set({ mustChange: false })
      .where(eq(pinCredential.userId, userId));
    expect(await readPinState(db, { organizationId: orgA, userId })).toBe('set');
    // One draw in ten thousand repeats the first PIN; draw again until it differs.
    let second = await issue(orgA, userId);
    while (second.temporaryPin === first.temporaryPin) {
      second = await issue(orgA, userId);
    }
    expect(await accepts(userId, first.temporaryPin)).toBe(false);
    expect(await accepts(userId, second.temporaryPin)).toBe(true);
    expect(await readPinState(db, { organizationId: orgA, userId })).toBe('must-change');
    expect(
      await db.select().from(pinCredential).where(eq(pinCredential.userId, userId)),
    ).toHaveLength(1);
  });

  it('IAM-D04 TC3 leaves one PIN, the later answered one, when two are issued at once', async () => {
    const userId = await makePerson(orgA);
    const results = await Promise.all([issue(orgA, userId), issue(orgA, userId)]);
    expect(
      await db.select().from(pinCredential).where(eq(pinCredential.userId, userId)),
    ).toHaveLength(1);
    const working = await Promise.all(
      results.map((result) => accepts(userId, result.temporaryPin)),
    );
    expect(working.filter(Boolean).length).toBeGreaterThanOrEqual(1);
    // Two draws can be the same digits, in which case both match the one stored hash.
    if (results[0]?.temporaryPin !== results[1]?.temporaryPin) {
      expect(working.filter(Boolean)).toHaveLength(1);
    }
  });

  it('IAM-D04 TC5 refuses a person who is not in the organisation and reads nothing across', async () => {
    const userId = await makePerson(orgB);
    await expect(issue(orgA, userId)).rejects.toBeInstanceOf(PinError);
    expect(await storedRow(userId)).toBeUndefined();
    await issue(orgB, userId);
    expect(await readPinState(db, { organizationId: orgA, userId })).toBe('none');
    expect(await readPinState(db, { organizationId: orgB, userId })).toBe('must-change');
  });
});
