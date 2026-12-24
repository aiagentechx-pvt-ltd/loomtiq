import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createAuth } from './auth.js';
import { issueBadge } from './badge.js';
import type { IamDatabase } from './db.js';
import { loadEnv } from './env.js';
import { enrolDevice, revokeDevice } from './floor-device.js';
import { noteRecent } from './floor-recent.js';
import { attemptKey, beginAttempt, finishAttempt, takeSignInEvents } from './sign-in-attempts.js';
import { checkFloorCredential, type FloorPerson } from './floor-check.js';
import { openIntegrationDatabase } from './integration-database.js';
import type { Iam } from './login.js';
import { configureHashPool, observeHashChecks, SCRYPT_COST } from './password-hash.js';
import { issuePin } from './pin.js';
import { resolvePolicy, savePolicyLevel } from './policy.js';
import { floorRecent, login, organization, pinCredential, signInAttempt, user } from './schema.js';

const secret = 'local-only-iam-secret-change-me-now';
const SCRYPT_TEST_TIMEOUT_MS = 60_000;
const OLD_COST = 16384;
const RIGHT_PIN_FIELDS = { mustChange: false, expiresAt: null };

const env = loadEnv({
  IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
  BETTER_AUTH_SECRET: secret,
  IAM_BASE_URL: 'http://localhost:3100',
  IAM_WEB_CLIENT_ID: 'loomtiq-web',
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_WEB_REDIRECT_URIS: 'http://localhost:4200/auth/callback',
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: 'http://localhost:4200/',
  IAM_API_AUDIENCE: 'http://localhost:3000',
  IAM_TRUSTED_ORIGINS: 'http://localhost:3100,http://localhost:4200',
  IAM_SEED_LOGIN_ID: 'EMP-0001',
  IAM_SEED_PASSWORD: 'local-dev-password',
  IAM_SEED_ORG_SLUG: 'dev',
});

/** Client addresses are unique to this run: attempts outlive it in the shared database and would count against the next. */
const runOctet = 20 + Math.floor(Math.random() * 200);

describe('floor credential check (integration)', () => {
  let db: IamDatabase;
  let iam: Iam;
  let close: () => Promise<void>;
  let orgA: string;
  let orgB: string;
  let addressCounter = 0;

  const nextIp = () => {
    addressCounter += 1;
    return `${runOctet}.${addressCounter}.0.1`;
  };

  async function makeOrganization(): Promise<string> {
    const id = randomUUID();
    await db
      .insert(organization)
      .values({ id, name: `Floor ${id}`, slug: `floor-${id}`, createdAt: new Date() });
    return id;
  }

  /** A person with a login, a badge and a PIN they chose. */
  async function makePerson(organizationId: string) {
    const userId = randomUUID();
    const code = `EMP-${userId}`;
    await db.insert(user).values({ id: userId, name: 'Asha', email: `${userId}@floor.invalid` });
    await db
      .insert(login)
      .values({ userId, organizationId, loginId: code, loginKey: code.toLowerCase() });
    const { temporaryPin: pin } = await issuePin(db, {
      organizationId,
      userId,
      issuedBy: 'admin-1',
    });
    await db.update(pinCredential).set(RIGHT_PIN_FIELDS).where(eq(pinCredential.userId, userId));
    const { qrPayload } = await issueBadge(db, { organizationId, userId, issuedBy: 'admin-1' });
    return { userId, code, pin, badgeToken: qrPayload };
  }

  async function makeDevice(organizationId: string): Promise<{ id: string; credential: string }> {
    const { device, credential } = await enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel: null,
      enrolledBy: 'admin-1',
    });
    return { id: device.id, credential };
  }

  /** Puts the person on the device's recent list, as the sign-in endpoint does after a sign-in. */
  async function markRecent(device: { id: string }, person: { userId: string }) {
    expect(
      await noteRecent(db, { organizationId: orgA, deviceId: device.id, userId: person.userId }),
    ).toBe(true);
  }

  async function setPolicy(
    organizationId: string,
    patch: Record<string, number | boolean>,
    application: 'mobile' | null = 'mobile',
  ) {
    const saved = await savePolicyLevel(db, {
      organizationId,
      application,
      patch,
      expectedVersion: 0,
      updatedBy: 'admin-1',
    });
    expect(saved).not.toBe('conflict');
  }

  const check =
    (deviceCredential: string, ip = nextIp()) =>
    (person: FloorPerson, pin: string) =>
      checkFloorCredential(iam, {
        deviceCredential,
        person,
        pin,
        client: { ip, userAgent: 'vitest' },
      });

  const attemptsFrom = (ip: string) =>
    db.select().from(signInAttempt).where(eq(signInAttempt.ip, ip));

  /** How many scrypt checks of each cost `run` starts. */
  async function hashChecksOf(run: () => Promise<unknown>): Promise<Record<number, number>> {
    const counts: Record<number, number> = {};
    observeHashChecks((cost) => {
      counts[cost] = (counts[cost] ?? 0) + 1;
    });
    try {
      await run();
    } finally {
      observeHashChecks(null);
    }
    return counts;
  }

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    iam = { auth: createAuth(db, env), db };
  });

  beforeEach(async () => {
    [orgA, orgB] = [await makeOrganization(), await makeOrganization()];
  });

  // Only the organisations this test created. The cascade removes their logins, devices and PINs.
  afterEach(async () => {
    configureHashPool(2, 64);
    await Promise.all(
      [orgA, orgB].map((id) => db.delete(organization).where(eq(organization.id, id))),
    );
  });

  afterAll(() => close());

  it(
    'IAM-F01 TC1 returns the person for a right badge and PIN, and settles the attempt as a delivered success',
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      const ip = nextIp();
      expect(
        await check(device.credential, ip)({ badgeToken: person.badgeToken }, person.pin),
      ).toEqual({
        status: 'ok',
        userId: person.userId,
        mustChangePin: false,
      });
      const [row] = await attemptsFrom(ip);
      // Delivered already: the endpoint records the floor login, so the drain writes no event.
      expect([row?.outcome, row?.userId, row?.organizationId, row?.category]).toEqual([
        'success',
        person.userId,
        orgA,
        null,
      ]);
      expect(row?.deliveredAt).not.toBeNull();
      // A temporary PIN works too, and asks for a change.
      const { temporaryPin } = await issuePin(db, {
        organizationId: orgA,
        userId: person.userId,
        issuedBy: 'admin-1',
      });
      expect(await check(device.credential)({ userId: person.userId }, temporaryPin)).toEqual({
        status: 'ok',
        userId: person.userId,
        mustChangePin: true,
        temporaryPin: { issuedAt: expect.any(Date), expiresAt: expect.any(Date) },
      });
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 refuses an expired temporary PIN',
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      const { temporaryPin } = await issuePin(db, {
        organizationId: orgA,
        userId: person.userId,
        issuedBy: 'admin-1',
      });
      await db
        .update(pinCredential)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(pinCredential.userId, person.userId));
      const ip = nextIp();
      expect(await check(device.credential, ip)({ userId: person.userId }, temporaryPin)).toEqual({
        status: 'wrong',
      });
      expect((await attemptsFrom(ip)).map((row) => row.category)).toEqual(['temporary-expired']);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 TC2 counts badge and code guesses of one person on one counter',
    async () => {
      const limit = 2;
      await setPolicy(orgA, { 'throttle.attempts': limit }, null);
      expect((await resolvePolicy(db, orgA, 'mobile')).values.throttle.attempts).toBe(limit);
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      const ip = nextIp();
      for (let guess = 0; guess < limit; guess += 1) {
        expect(
          await check(device.credential, ip)({ badgeToken: person.badgeToken }, 'x-wrong'),
        ).toEqual({ status: 'wrong' });
      }
      // The right PIN by employee code is now refused without any hashing: the counter is shared.
      const costs = await hashChecksOf(async () => {
        expect(
          await check(device.credential, ip)({ employeeCode: person.code }, person.pin),
        ).toEqual({
          status: 'wrong',
        });
      });
      expect(costs).toEqual({});
      // So is the same person's tile: three routes, one counter.
      const tileCosts = await hashChecksOf(async () => {
        expect(await check(device.credential, ip)({ userId: person.userId }, person.pin)).toEqual({
          status: 'wrong',
        });
      });
      expect(tileCosts).toEqual({});
      expect((await attemptsFrom(ip)).map((row) => row.outcome).sort()).toEqual([
        'failure',
        'failure',
        'throttled',
      ]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 TC3 gives the generic answer and checks no PIN for an unknown or revoked device',
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      const revoked = await makeDevice(orgA);
      expect(
        await revokeDevice(db, {
          organizationId: orgA,
          id: revoked.id,
          expectedVersion: 1,
          revokedBy: 'admin-1',
        }),
      ).not.toBe('conflict');
      const unknownIp = nextIp();
      const revokedIp = nextIp();
      const costs = await hashChecksOf(async () => {
        const unknown = await check('not-a-credential', unknownIp)(
          { userId: person.userId },
          person.pin,
        );
        const gone = await check(revoked.credential, revokedIp)(
          { userId: person.userId },
          person.pin,
        );
        expect([unknown, gone]).toEqual([{ status: 'wrong' }, { status: 'wrong' }]);
      });
      expect(costs).toEqual({});
      // An unknown credential belongs to nobody; a revoked one is its customer's.
      const rowFields = (row: typeof signInAttempt.$inferSelect | undefined) => [
        row?.outcome,
        row?.category,
        row?.organizationId,
        row?.deviceId,
      ];
      expect((await attemptsFrom(unknownIp)).map(rowFields)).toEqual([
        ['failure', 'unknown-device', null, null],
      ]);
      expect((await attemptsFrom(revokedIp)).map(rowFields)).toEqual([
        ['failure', 'unknown-device', orgA, revoked.id],
      ]);
      // The same person still signs in on a live device: nothing was counted against them.
      expect(await check(device.credential)({ userId: person.userId }, person.pin)).toMatchObject({
        status: 'ok',
      });
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-D07 the floor check puts the device id on every attempt it begins for a known device',
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      await setPolicy(orgA, { 'floor.codePinAllowed': false });
      const ips = [nextIp(), nextIp(), nextIp(), nextIp()];
      await check(device.credential, ips[0])({ badgeToken: person.badgeToken }, 'wrong-pin');
      await check(device.credential, ips[1])({ badgeToken: person.badgeToken }, person.pin);
      await check(device.credential, ips[2])({ employeeCode: person.code }, person.pin);
      await check(device.credential, ips[3])({ userId: randomUUID() }, person.pin);
      const rows = (await Promise.all(ips.map(attemptsFrom))).flat();
      expect(rows.map((row) => [row.category, row.deviceId])).toEqual([
        ['wrong-pin', device.id],
        [null, device.id],
        ['code-pin-not-allowed', device.id],
        ['recent-not-allowed', device.id],
      ]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    "IAM-D07 a revoked device's attempt reaches its customer's security log",
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      expect(
        await revokeDevice(db, {
          organizationId: orgA,
          id: device.id,
          expectedVersion: 1,
          revokedBy: 'admin-1',
        }),
      ).not.toBe('conflict');
      const ip = nextIp();
      const costs = await hashChecksOf(async () => {
        expect(
          await check(device.credential, ip)({ badgeToken: person.badgeToken }, person.pin),
        ).toEqual({ status: 'wrong' });
      });
      expect(costs).toEqual({});
      const [row] = await attemptsFrom(ip);
      expect(row?.accountKey).toBe(attemptKey(secret, orgA, `device:${device.id}`));
      const events = await takeSignInEvents(db, { limit: 100, organizationIds: [orgA] });
      expect(
        events.map((event) => [event.organizationId, event.category, event.deviceId, event.ip]),
      ).toEqual([[orgA, 'unknown-device', device.id, ip]]);
      expect(await takeSignInEvents(db, { limit: 100, organizationIds: [orgB] })).toEqual([]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 TC4 refuses a code with a PIN when the policy does not allow it, and still allows a badge',
    async () => {
      await setPolicy(orgA, { 'floor.codePinAllowed': false });
      expect((await resolvePolicy(db, orgA, 'mobile')).values.floor.codePinAllowed).toBe(false);
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      const ip = nextIp();
      const costs = await hashChecksOf(async () => {
        expect(
          await check(device.credential, ip)({ employeeCode: person.code }, person.pin),
        ).toEqual({
          status: 'wrong',
        });
      });
      expect(costs).toEqual({});
      expect((await attemptsFrom(ip)).map((row) => [row.outcome, row.category])).toEqual([
        ['failure', 'code-pin-not-allowed'],
      ]);
      expect(
        await check(device.credential)({ badgeToken: person.badgeToken }, person.pin),
      ).toMatchObject({
        status: 'ok',
      });
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 refuses a recent-person tile when the policy does not show recent people, and still allows code and badge',
    async () => {
      await setPolicy(orgA, { 'floor.recentShown': false });
      expect((await resolvePolicy(db, orgA, 'mobile')).values.floor.recentShown).toBe(false);
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      const ip = nextIp();
      const costs = await hashChecksOf(async () => {
        expect(await check(device.credential, ip)({ userId: person.userId }, person.pin)).toEqual({
          status: 'wrong',
        });
      });
      expect(costs).toEqual({});
      expect((await attemptsFrom(ip)).map((row) => [row.outcome, row.category])).toEqual([
        ['failure', 'recent-not-allowed'],
      ]);
      expect(
        await check(device.credential)({ employeeCode: person.code }, person.pin),
      ).toMatchObject({ status: 'ok' });
      expect(
        await check(device.credential)({ badgeToken: person.badgeToken }, person.pin),
      ).toMatchObject({ status: 'ok' });
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 refuses a user id that is not a UUID without an error',
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      const ip = nextIp();
      expect(await check(device.credential, ip)({ userId: 'not-a-uuid' }, person.pin)).toEqual({
        status: 'wrong',
      });
      expect((await attemptsFrom(ip)).map((row) => row.category)).toEqual(['recent-not-allowed']);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-D06 accepts a tile only within twice the shown count, and a disabled newer person does not count',
    async () => {
      await setPolicy(orgA, { 'floor.recentCount': 1 });
      const device = await makeDevice(orgA);
      const [oldest, middle, newest, disabled] = [
        await makePerson(orgA),
        await makePerson(orgA),
        await makePerson(orgA),
        await makePerson(orgA),
      ];
      const minutesAgo = [oldest, middle, newest, disabled];
      for (const [index, person] of minutesAgo.entries()) {
        await markRecent(device, person);
        await db
          .update(floorRecent)
          .set({ lastSignedInAt: new Date(Date.now() - (minutesAgo.length - index) * 60_000) })
          .where(eq(floorRecent.userId, person.userId));
      }
      // The disabled person is the newest, so with them counted the middle one would be third.
      await db
        .update(login)
        .set({ disabledAt: new Date() })
        .where(eq(login.userId, disabled.userId));
      const ip = nextIp();
      const costs = await hashChecksOf(async () => {
        expect(await check(device.credential, ip)({ userId: oldest.userId }, oldest.pin)).toEqual({
          status: 'wrong',
        });
      });
      expect(costs).toEqual({});
      expect((await attemptsFrom(ip)).map((row) => row.category)).toEqual(['recent-not-allowed']);
      expect(await check(device.credential)({ userId: middle.userId }, middle.pin)).toMatchObject({
        status: 'ok',
      });
      expect(await check(device.credential)({ userId: newest.userId }, newest.pin)).toMatchObject({
        status: 'ok',
      });
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-D06 refuses a tile for someone who is not on the device recent list, with no PIN check',
    async () => {
      const device = await makeDevice(orgA);
      const otherDevice = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(otherDevice, person);
      const ip = nextIp();
      const costs = await hashChecksOf(async () => {
        expect(await check(device.credential, ip)({ userId: person.userId }, person.pin)).toEqual({
          status: 'wrong',
        });
        expect(await check(device.credential, ip)({ userId: randomUUID() }, person.pin)).toEqual({
          status: 'wrong',
        });
      });
      expect(costs).toEqual({});
      const rows = await attemptsFrom(ip);
      expect(
        rows.map((row) => [row.outcome, row.category, row.organizationId, row.userId]),
      ).toEqual([
        ['failure', 'recent-not-allowed', orgA, null],
        ['failure', 'recent-not-allowed', orgA, null],
      ]);
      // Both are counted under the device, not under the person, so they do not slow the person down.
      expect(new Set(rows.map((row) => row.accountKey)).size).toBe(1);
      await markRecent(device, person);
      expect(await check(device.credential)({ userId: person.userId }, person.pin)).toMatchObject({
        status: 'ok',
      });
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 TC5 says access-not-active for a disabled login with the right PIN, and wrong for a wrong PIN',
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      await db.update(login).set({ disabledAt: new Date() }).where(eq(login.userId, person.userId));
      const rightIp = nextIp();
      const wrongIp = nextIp();
      expect(
        await check(device.credential, rightIp)({ employeeCode: person.code }, person.pin),
      ).toEqual({
        status: 'access-not-active',
      });
      expect(
        await check(device.credential, wrongIp)({ employeeCode: person.code }, 'x-wrong'),
      ).toEqual({
        status: 'wrong',
      });
      expect((await attemptsFrom(rightIp)).map((row) => [row.outcome, row.category])).toEqual([
        ['failure', 'access-not-active'],
      ]);
      expect((await attemptsFrom(wrongIp)).map((row) => [row.outcome, row.category])).toEqual([
        ['failure', 'wrong-pin'],
      ]);
      // By user id the right PIN says so; by badge a disabled login is not found at all.
      expect(await check(device.credential)({ userId: person.userId }, person.pin)).toEqual({
        status: 'access-not-active',
      });
      expect(await check(device.credential)({ badgeToken: person.badgeToken }, person.pin)).toEqual(
        { status: 'wrong' },
      );
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 TC6 does the same reads and writes for an unknown badge and code and a wrong PIN, by code and by tile',
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      const cases: [string, FloorPerson, string][] = [
        ['unknown-badge', { badgeToken: 'lq1.not-a-real-badge' }, 'unknown-badge'],
        ['unknown-code', { employeeCode: 'NOBODY-9' }, 'unknown-code'],
        ['wrong-pin', { employeeCode: person.code }, 'wrong-pin'],
        ['wrong-pin-tile', { userId: person.userId }, 'wrong-pin'],
      ];
      const shapes = [];
      const keys = new Set<string>();
      for (const [, who, category] of cases) {
        const ip = nextIp();
        const costs = await hashChecksOf(async () => {
          expect(await check(device.credential, ip)(who, 'x-wrong')).toEqual({ status: 'wrong' });
        });
        expect(costs).toEqual({ [SCRYPT_COST.N]: 1, [OLD_COST]: 1 });
        const rows = await attemptsFrom(ip);
        expect(rows).toHaveLength(1);
        const [row] = rows;
        expect(row?.category).toBe(category);
        keys.add(row?.accountKey ?? '');
        shapes.push([
          row?.outcome,
          row?.organizationId,
          row?.userAgent,
          row?.deliveredAt,
          row?.claimedUntil,
          row?.deliveryAttempts,
        ]);
      }
      expect(shapes[1]).toEqual(shapes[0]);
      expect(shapes[2]).toEqual(shapes[0]);
      // The person's code and tile attempts share their login key, so the throttle counts both.
      expect(keys.size).toBe(cases.length - 1);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 TC7 hashes nothing for a throttled attempt even with the right PIN',
    async () => {
      await setPolicy(orgA, { 'throttle.attempts': 1 }, null);
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      const ip = nextIp();
      await check(device.credential, ip)({ userId: person.userId }, 'x-wrong');
      const costs = await hashChecksOf(async () => {
        expect(await check(device.credential, ip)({ userId: person.userId }, person.pin)).toEqual({
          status: 'wrong',
        });
      });
      expect(costs).toEqual({});
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 TC8 refuses a badge of one organisation on a device of another',
    async () => {
      const deviceB = await makeDevice(orgB);
      const person = await makePerson(orgA);
      const ip = nextIp();
      expect(
        await check(deviceB.credential, ip)({ badgeToken: person.badgeToken }, person.pin),
      ).toEqual({
        status: 'wrong',
      });
      expect(
        (await attemptsFrom(ip)).map((row) => [row.organizationId, row.category, row.userId]),
      ).toEqual([[orgB, 'unknown-badge', null]]);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 TC8 refuses a code and a user id of one organisation on a device of another',
    async () => {
      const deviceB = await makeDevice(orgB);
      const person = await makePerson(orgA);
      // Put on the list directly, as no call would: the person lookup must still stay in the organisation.
      await db
        .insert(floorRecent)
        .values({ deviceId: deviceB.id, userId: person.userId, lastSignedInAt: new Date() });
      const codeIp = nextIp();
      const tileIp = nextIp();
      expect(
        await check(deviceB.credential, codeIp)({ employeeCode: person.code }, person.pin),
      ).toEqual({ status: 'wrong' });
      expect(
        await check(deviceB.credential, tileIp)({ userId: person.userId }, person.pin),
      ).toEqual({ status: 'wrong' });
      for (const ip of [codeIp, tileIp]) {
        expect(
          (await attemptsFrom(ip)).map((row) => [
            row.organizationId,
            row.outcome,
            row.userId,
            row.category,
          ]),
        ).toEqual([[orgB, 'failure', null, 'unknown-code']]);
      }
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 answers busy and records nothing when the hash pool is full',
    async () => {
      const device = await makeDevice(orgA);
      const person = await makePerson(orgA);
      await markRecent(device, person);
      await setPolicy(orgA, { 'throttle.attempts': 20 }, null);
      configureHashPool(1, 0);
      const ips = Array.from({ length: 4 }, nextIp);
      const answers = await Promise.all(
        ips.map((ip) => check(device.credential, ip)({ userId: person.userId }, 'x-wrong')),
      );
      configureHashPool(2, 64);
      expect(answers).toContainEqual({ status: 'busy' });
      const settled = (await Promise.all(ips.map(attemptsFrom))).flat();
      expect(settled.every((row) => row.category === 'wrong-pin')).toBe(true);
      expect(settled.length).toBeLessThan(ips.length);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  describe('#1226 who a wrong PIN is counted for', () => {
    /** With one attempt for each person, a device or an address may fail four times. */
    const SENDER_LIMIT = 4;
    const CUSTOMER_LIMIT = 50;

    const outcomesOf = async (ip: string) =>
      (await attemptsFrom(ip)).map((row) => row.outcome).sort();

    /** A wrong PIN for a person nobody else is guessing. */
    async function mistype(deviceCredential: string, ip = nextIp()): Promise<void> {
      const person = await makePerson(orgA);
      await check(deviceCredential, ip)({ badgeToken: person.badgeToken }, 'x-wrong');
      const [row] = await db
        .select({ category: signInAttempt.category })
        .from(signInAttempt)
        .where(eq(signInAttempt.userId, person.userId));
      expect(row?.category).toBe('wrong-pin');
    }

    async function lockedDevice(ip?: string) {
      const device = await makeDevice(orgA);
      for (let guess = 0; guess < SENDER_LIMIT; guess += 1) {
        await mistype(device.credential, ip);
      }
      return device;
    }

    async function signInStatus(deviceCredential: string, ip = nextIp()): Promise<string> {
      const person = await makePerson(orgA);
      return (await check(deviceCredential, ip)({ badgeToken: person.badgeToken }, person.pin))
        .status;
    }

    const LIMITS = { attempts: 1, windowMinutes: 15 };

    /** A password sign-in of a person nobody else is guessing: no device. */
    const passwordSource = (ip: string) => ({
      organizationId: orgA,
      accountKey: randomUUID(),
      ip,
      userAgent: null,
    });
    const passwordAttemptFrom = (ip: string) => beginAttempt(db, passwordSource(ip), LIMITS);

    beforeEach(() => setPolicy(orgA, { 'throttle.attempts': 1 }, null));

    it('#1226 TC2 wrong PINs on other devices behind the address do not stop a right one', async () => {
      const ip = nextIp();
      for (let guess = 0; guess <= SENDER_LIMIT; guess += 1) {
        await mistype((await makeDevice(orgA)).credential, ip);
      }

      expect(await signInStatus((await makeDevice(orgA)).credential, ip)).toBe('ok');
    });

    it('#1226 TC3 a device that failed too often is stopped at any address, and no other device is', async () => {
      const device = await lockedDevice();

      expect(await signInStatus(device.credential)).toBe('wrong');
      expect(await signInStatus((await makeDevice(orgA)).credential)).toBe('ok');
    });

    it('#1226 TC4 a person guessed on one device is stopped on another, where others sign in', async () => {
      const person = await makePerson(orgA);
      const other = await makeDevice(orgA);
      await check((await makeDevice(orgA)).credential)({ badgeToken: person.badgeToken }, 'x');

      expect(await check(other.credential)({ badgeToken: person.badgeToken }, person.pin)).toEqual({
        status: 'wrong',
      });
      expect(await signInStatus(other.credential)).toBe('ok');
    });

    it('#1226 TC5 revoked devices are counted for their address', async () => {
      const ip = nextIp();
      for (let guess = 0; guess <= SENDER_LIMIT; guess += 1) {
        const device = await makeDevice(orgA);
        await revokeDevice(db, {
          organizationId: orgA,
          id: device.id,
          expectedVersion: 1,
          revokedBy: 'admin-1',
        });
        await signInStatus(device.credential, ip);
      }

      expect(await outcomesOf(ip)).toEqual([
        ...Array.from({ length: SENDER_LIMIT }, () => 'failure'),
        'throttled',
      ]);
      expect((await passwordAttemptFrom(ip)).throttled).toBe(true);
    });

    it('#1226 TC5 unknown devices are counted for their address', async () => {
      const ip = nextIp();
      // Four times the five attempts of the default policy, which an unknown device gets.
      const defaultLimit = 20;
      for (let guess = 0; guess <= defaultLimit; guess += 1) {
        await signInStatus(`no-such-device-${randomUUID()}`, ip);
      }

      expect((await outcomesOf(ip)).filter((outcome) => outcome === 'throttled')).toHaveLength(1);
    });

    it('#1226 TC5 password sign-ins are counted for their address, without the wrong PINs of enrolled devices there', async () => {
      const ip = nextIp();
      await lockedDevice(ip);

      for (let guess = 0; guess < SENDER_LIMIT; guess += 1) {
        expect((await passwordAttemptFrom(ip)).throttled).toBe(false);
      }
      expect((await passwordAttemptFrom(ip)).throttled).toBe(true);
    });

    it('#1226 TC7 each device or address that is locked leaves one throttled row in the log', async () => {
      const ip = nextIp();
      const lockedIds: string[] = [];
      for (let locked = 0; locked < 2; locked += 1) {
        const device = await lockedDevice(ip);
        lockedIds.push(device.id);
        await signInStatus(device.credential, ip);
        await signInStatus(device.credential, ip);
      }
      for (let guess = 0; guess < SENDER_LIMIT; guess += 1) {
        await passwordAttemptFrom(ip);
      }
      for (let refused = 0; refused < 2; refused += 1) {
        const source = passwordSource(ip);
        const attempt = await beginAttempt(db, source, LIMITS);
        expect(attempt.throttled).toBe(true);
        await finishAttempt(db, attempt.id, source, {
          outcome: 'throttled',
          category: 'throttled',
        });
      }

      const throttled = (await attemptsFrom(ip)).filter((row) => row.outcome === 'throttled');
      expect(throttled).toHaveLength(3);
      expect(new Set(throttled.map((row) => row.deviceId))).toEqual(new Set([...lockedIds, null]));
    });

    it('#1226 TC8 when a customer is under attack only the devices that have failed are slowed', async () => {
      const ip = nextIp();
      const failed = await makeDevice(orgA);
      await mistype(failed.credential, ip);
      await db.insert(signInAttempt).values(
        Array.from({ length: CUSTOMER_LIMIT }, () => ({
          organizationId: orgA,
          accountKey: randomUUID(),
          ip: nextIp(),
          outcome: 'failure',
          category: 'unknown-code',
          occurredAt: new Date(),
        })),
      );

      expect(await signInStatus((await makeDevice(orgA)).credential, ip)).toBe('ok');
      expect(await signInStatus(failed.credential)).toBe('wrong');
    });
  });
});
