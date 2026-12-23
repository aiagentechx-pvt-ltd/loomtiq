import { randomBytes, randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import { createAuth, type IamAuth } from './auth.js';
import { PEER_HEADER } from './client-address.js';
import type { IamDatabase } from './db.js';
import { ensureNativeClient, ensureWebClient } from './ensure-client.js';
import { loadEnv } from './env.js';
import { enrolDevice, revokeDevice } from './floor-device.js';
import { noteRecent } from './floor-recent.js';
import { openIntegrationDatabase } from './integration-database.js';
import { savePolicyLevel } from './policy.js';
import type { PolicyPatch } from './policy-values.js';
import { login, organization, user } from './schema.js';

const issuerOrigin = 'http://127.0.0.1:4104';
const fieldEnv = loadEnv({
  NODE_ENV: 'test',
  IAM_API_AUDIENCE: 'http://localhost:3000',
  IAM_BASE_URL: issuerOrigin,
  IAM_TRUSTED_ORIGINS: issuerOrigin,
  IAM_WEB_CLIENT_ID: 'loomtiq-web',
  IAM_WEB_REDIRECT_URIS: `${issuerOrigin}/oidc-callback`,
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${issuerOrigin}/signed-out`,
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_DATABASE_URL: 'postgres://unused.invalid/iam',
  BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
  IAM_TRUSTED_PROXY_HOPS: '0',
  IAM_NATIVE_CLIENT_ID: 'loomtiq-field',
  IAM_NATIVE_REDIRECT_URIS: 'com.loomtiq.field:/oauth/callback',
});

/** The read's per-address limit in one window (`createRequestLimiter`'s default). */
const REQUESTS_PER_WINDOW = 60;

const errorAnswer = z.object({ code: z.string() });

/** Client addresses unique to this run, so the limiter of one test never counts another's requests. */
const runOctet = 20 + Math.floor(Math.random() * 200);

describe('floor device read (integration)', () => {
  let db: IamDatabase;
  let auth: IamAuth;
  let close: () => Promise<void>;
  let organizationId: string;
  let organizationsMade: string[] = [];
  let addressesUsed = 0;

  const nextAddress = (): string => {
    addressesUsed += 1;
    return `10.${runOctet}.${addressesUsed}.9`;
  };

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
    auth = createAuth(db, fieldEnv);
    await ensureWebClient(auth, fieldEnv);
    await ensureNativeClient(auth, fieldEnv);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function newOrganization(): Promise<string> {
    const id = randomUUID();
    await db.insert(organization).values({
      id,
      name: `Floor device read ${id}`,
      slug: `floor-device-read-${id}`,
      createdAt: new Date(),
    });
    organizationsMade.push(id);
    return id;
  }

  beforeEach(async () => {
    organizationId = await newOrganization();
  });

  // The cascade removes the organisations' logins, devices and recent rows.
  afterEach(async () => {
    await db.delete(organization).where(inArray(organization.id, organizationsMade));
    organizationsMade = [];
  });

  afterAll(() => close());

  async function newWorker(inOrganization: string, name: string): Promise<string> {
    const userId = randomUUID();
    const employeeCode = `FD-${userId.slice(0, 8)}`;
    await db.insert(user).values({ id: userId, name, email: `${userId}@x.invalid` });
    await db.insert(login).values({
      userId,
      organizationId: inOrganization,
      loginId: employeeCode,
      loginKey: employeeCode.toLowerCase(),
    });
    return userId;
  }

  async function newDevice(inOrganization: string, branchId = randomUUID()) {
    const enrolled = await enrolDevice(db, {
      organizationId: inOrganization,
      branchId,
      locationLabel: 'Gate 2',
      enrolledBy: 'supervisor-1',
    });
    return { id: enrolled.device.id, credential: enrolled.credential, branchId };
  }

  async function savePolicy(application: 'mobile' | null, patch: PolicyPatch): Promise<void> {
    const saved = await savePolicyLevel(db, {
      organizationId,
      application,
      patch,
      expectedVersion: 0,
      updatedBy: 'supervisor-1',
    });
    expect(saved).not.toBe('conflict');
  }

  const readFloorDevice = (body: Record<string, unknown>, address: string) =>
    auth.handler(
      new Request(`${issuerOrigin}/api/auth/floor/device`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          origin: issuerOrigin,
          [PEER_HEADER]: address,
        },
        body: JSON.stringify(body),
      }),
    );

  it('IAM-F04 TC1 an enrolled device reads its place, the mobile-level policy and only its own recent people', async () => {
    await savePolicy(null, { idleMinutes: 20, absoluteHours: 10, warnSeconds: 90 });
    await savePolicy('mobile', { 'pin.length': 6, 'floor.codePinAllowed': false });
    const device = await newDevice(organizationId);
    const ownWorker = await newWorker(organizationId, 'Asha Rao');
    expect(await noteRecent(db, { organizationId, deviceId: device.id, userId: ownWorker })).toBe(
      true,
    );
    // Someone on another device of the same customer, and someone of another customer.
    const otherDevice = await newDevice(organizationId);
    const otherDeviceWorker = await newWorker(organizationId, 'Ravi Kumar');
    expect(
      await noteRecent(db, { organizationId, deviceId: otherDevice.id, userId: otherDeviceWorker }),
    ).toBe(true);
    const otherOrganization = await newOrganization();
    const otherCustomerDevice = await newDevice(otherOrganization);
    const otherCustomerWorker = await newWorker(otherOrganization, 'Meena Iyer');
    expect(
      await noteRecent(db, {
        organizationId: otherOrganization,
        deviceId: otherCustomerDevice.id,
        userId: otherCustomerWorker,
      }),
    ).toBe(true);

    const answer = await readFloorDevice({ deviceCredential: device.credential }, nextAddress());

    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      locationLabel: 'Gate 2',
      branchId: device.branchId,
      pinLength: 6,
      codePinAllowed: false,
      idleMinutes: 20,
      absoluteHours: 10,
      warnSeconds: 90,
      recent: [{ userId: ownWorker, displayName: 'Asha Rao', initials: 'AR' }],
    });
  });

  it('IAM-F04 TC2 with floor.recentShown off the recent list is empty', async () => {
    await savePolicy('mobile', { 'floor.recentShown': false });
    const device = await newDevice(organizationId);
    const worker = await newWorker(organizationId, 'Asha Rao');
    expect(await noteRecent(db, { organizationId, deviceId: device.id, userId: worker })).toBe(
      true,
    );

    const answer = await readFloorDevice({ deviceCredential: device.credential }, nextAddress());

    expect(answer.status).toBe(200);
    expect(z.object({ recent: z.array(z.unknown()) }).parse(await answer.json()).recent).toEqual(
      [],
    );
  });

  it('IAM-F04 TC3 an unknown or revoked device gets one generic 401', async () => {
    const revoked = await newDevice(organizationId);
    expect(
      await revokeDevice(db, {
        organizationId,
        id: revoked.id,
        expectedVersion: 1,
        revokedBy: 'supervisor-1',
      }),
    ).not.toBe('conflict');
    const unknownCredential = randomBytes(24).toString('base64url');

    const answers = [];
    for (const body of [
      { deviceCredential: revoked.credential },
      { deviceCredential: unknownCredential },
      { credential: unknownCredential },
    ]) {
      const answer = await readFloorDevice(body, nextAddress());
      answers.push({ status: answer.status, text: await answer.text() });
    }

    const [first] = answers;
    expect(first?.status).toBe(401);
    expect(errorAnswer.parse(JSON.parse(first?.text ?? '')).code).toBe('INVALID_DEVICE');
    expect(answers).toEqual([first, first, first]);
  });

  it('IAM-F04 TC3 past the per-address limit the read is refused before any database work', async () => {
    const address = nextAddress();
    const unknownCredential = randomBytes(24).toString('base64url');
    for (let sent = 0; sent < REQUESTS_PER_WINDOW; sent += 1) {
      const answer = await readFloorDevice({ deviceCredential: unknownCredential }, address);
      expect(answer.status).toBe(401);
    }
    const device = await newDevice(organizationId);
    const selects = vi.spyOn(db, 'select');

    const limited = await readFloorDevice({ deviceCredential: device.credential }, address);

    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    expect(limited.headers.get('cache-control')).toBe('no-store');
    expect(selects).not.toHaveBeenCalled();
    // Another address is not slowed.
    const other = await readFloorDevice({ deviceCredential: device.credential }, nextAddress());
    expect(other.status).toBe(200);
  });

  it('IAM-F04 TC5 every answer says Cache-Control no-store', async () => {
    const device = await newDevice(organizationId);
    const read = await readFloorDevice({ deviceCredential: device.credential }, nextAddress());
    const refused = await readFloorDevice(
      { deviceCredential: randomBytes(24).toString('base64url') },
      nextAddress(),
    );

    expect(read.status).toBe(200);
    expect(read.headers.get('cache-control')).toBe('no-store');
    expect(refused.status).toBe(401);
    expect(refused.headers.get('cache-control')).toBe('no-store');
  });
});
