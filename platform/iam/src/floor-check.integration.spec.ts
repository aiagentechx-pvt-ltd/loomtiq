import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createAuth } from './auth.js';
import { issueBadge } from './badge.js';
import type { IamDatabase } from './db.js';
import { loadEnv } from './env.js';
import { enrolDevice, revokeDevice } from './floor-device.js';
import { noteRecent } from './floor-recent.js';
import { attemptKey, takeSignInEvents } from './sign-in-attempts.js';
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
});
