import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { openIntegrationDatabase } from './integration-database.js';
import { organization } from './schema.js';
import {
  acknowledgeSignInEvents,
  beginAttempt,
  finishAttempt,
  takeSignInEvents,
} from './sign-in-attempts.js';

const LIMITS = { attempts: 5, windowMinutes: 15 };

/** Addresses are unique to this run: attempts outlive it in the shared database and would count against the next. */
const runOctet = 20 + Math.floor(Math.random() * 200);

describe('sign-in attempts and the events taken from them (integration)', () => {
  let db: IamDatabase;
  let close: () => Promise<void>;
  let organizationId: string;
  let addressCounter = 0;

  const nextIp = () => {
    addressCounter += 1;
    return `${runOctet}.${addressCounter}.0.2`;
  };

  /** A failed attempt that is settled and ready to be taken. */
  async function failedAttempt(deviceId: string | undefined) {
    const source = {
      organizationId,
      accountKey: `key-${randomUUID()}`,
      ip: nextIp(),
      userAgent: 'vitest',
      device: deviceId === undefined ? undefined : { id: deviceId, isRevoked: false },
    };
    const attempt = await beginAttempt(db, source, LIMITS);
    await finishAttempt(db, attempt.id, source, { outcome: 'failure', category: 'wrong-pin' });
    return attempt.id;
  }

  async function takeAll() {
    const events = await takeSignInEvents(db, { limit: 100, organizationIds: [organizationId] });
    await acknowledgeSignInEvents(
      db,
      events.map((event) => event.id),
    );
    return events;
  }

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
  });

  beforeEach(async () => {
    organizationId = randomUUID();
    await db.insert(organization).values({
      id: organizationId,
      name: `Attempts ${organizationId}`,
      slug: `attempts-${organizationId}`,
      createdAt: new Date(),
    });
  });

  afterEach(async () => {
    await db.delete(organization).where(eq(organization.id, organizationId));
  });

  afterAll(() => close());

  it('IAM-D07 TC1 hands the product the device id of an attempt that came from a device', async () => {
    const deviceId = randomUUID();
    const id = await failedAttempt(deviceId);
    const events = await takeAll();
    expect(events.map((event) => [event.id, event.deviceId])).toEqual([[id, deviceId]]);
  });

  it('IAM-D07 TC2 leaves the device id empty for an attempt without one', async () => {
    const id = await failedAttempt(undefined);
    const events = await takeAll();
    expect(events.map((event) => [event.id, event.deviceId])).toEqual([[id, null]]);
  });
});
