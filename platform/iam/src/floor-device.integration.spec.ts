import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { createDatabase, type IamDatabase } from './db.js';
import { ensureDatabase } from './ensure-database.sql-escape.js';
import {
  enrolDevice,
  findDeviceByCredential,
  hashFloorCredential,
  listDevices,
  readDevice,
  revokeDevice,
} from './floor-device.js';
import { migrateIam } from './migrate.js';
import { floorDevice, organization } from './schema.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

describe('floor device storage (integration)', () => {
  let db: IamDatabase;
  let pool: Pool;
  let stop: () => Promise<void> = async () => undefined;
  let orgA: string;
  let orgB: string;

  async function makeOrganization(): Promise<string> {
    const id = randomUUID();
    await db
      .insert(organization)
      .values({ id, name: `Device ${id}`, slug: `device-${id}`, createdAt: new Date() });
    return id;
  }

  const enrol = (organizationId: string, locationLabel: string | null = 'Cutting floor') =>
    enrolDevice(db, {
      organizationId,
      branchId: randomUUID(),
      locationLabel,
      enrolledBy: 'admin-1',
    });

  beforeAll(async () => {
    const adminUrl = externalAdminUrl(process.env);
    let url: string;
    if (adminUrl) {
      url = await ensureDatabase(adminUrl, testDatabaseName(process.env));
    } else {
      const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
      const container = await new PostgreSqlContainer('postgres:18')
        .withDatabase(testDatabaseName(process.env))
        .withUsername('iam')
        .withPassword('iam')
        .start();
      url = container.getConnectionUri();
      stop = async () => {
        await container.stop();
      };
    }
    ({ db, pool } = createDatabase(url));
    await migrateIam(db);
  });

  beforeEach(async () => {
    orgA = await makeOrganization();
    orgB = await makeOrganization();
  });

  afterEach(async () => {
    // Only the organisations this test created. The cascade removes their devices.
    for (const id of [orgA, orgB]) {
      await db.delete(organization).where(eq(organization.id, id));
    }
  });

  afterAll(async () => {
    await pool.end();
    await stop();
  });

  it('IAM-D02 TC1 stores only the hash of the credential', async () => {
    const { device, credential } = await enrol(orgA);
    const [row] = await db.select().from(floorDevice).where(eq(floorDevice.id, device.id));
    expect(row?.credentialHash).toBe(hashFloorCredential(credential));
    expect(JSON.stringify(row)).not.toContain(credential);
    expect(JSON.stringify(device)).not.toContain(row?.credentialHash ?? 'missing');
    expect(device.version).toBe(1);
    expect(device.revokedAt).toBeNull();
  });

  it('IAM-D02 TC2 finds an active device and not a revoked or unknown one', async () => {
    const { device, credential } = await enrol(orgA);
    expect((await findDeviceByCredential(db, credential))?.id).toBe(device.id);
    expect(await findDeviceByCredential(db, 'not-a-credential')).toBeNull();

    expect(
      await revokeDevice(db, {
        organizationId: orgA,
        id: device.id,
        expectedVersion: 1,
        revokedBy: 'admin-1',
      }),
    ).not.toBe('conflict');
    expect(await findDeviceByCredential(db, credential)).toBeNull();
  });

  it('IAM-D02 TC3 matches a credential to its own organisation only', async () => {
    const { device, credential } = await enrol(orgB);
    const found = await findDeviceByCredential(db, credential);
    expect(found?.id).toBe(device.id);
    expect(found?.organizationId).toBe(orgB);
    expect(await listDevices(db, orgA, 'all')).toEqual([]);
    expect(await readDevice(db, orgA, device.id)).toBeNull();
  });

  it('IAM-D02 TC4 refuses a stale version and changes nothing', async () => {
    const { device } = await enrol(orgA);
    const result = await revokeDevice(db, {
      organizationId: orgA,
      id: device.id,
      expectedVersion: 7,
      revokedBy: 'admin-1',
    });
    expect(result).toBe('conflict');
    expect(await readDevice(db, orgA, device.id)).toEqual(device);
  });

  it('IAM-D02 TC5 leaves an already revoked device as it was', async () => {
    const { device } = await enrol(orgA);
    const first = await revokeDevice(db, {
      organizationId: orgA,
      id: device.id,
      expectedVersion: 1,
      revokedBy: 'admin-1',
    });
    expect(first).toMatchObject({ status: 'revoked' });
    const second = await revokeDevice(db, {
      organizationId: orgA,
      id: device.id,
      expectedVersion: 1,
      revokedBy: 'admin-2',
    });
    expect(second).toEqual({
      status: 'already-revoked',
      device: await readDevice(db, orgA, device.id),
    });
    expect(second).toMatchObject({ device: { revokedBy: 'admin-1', version: 2 } });
  });

  it('#657 TC1 tells the loser of two concurrent revokes that the device was already revoked', async () => {
    const { device } = await enrol(orgA);
    const revokeAs = (revokedBy: string) =>
      revokeDevice(db, { organizationId: orgA, id: device.id, expectedVersion: 1, revokedBy });

    const results = await Promise.all([revokeAs('admin-1'), revokeAs('admin-2')]);

    const statuses = results.map((result) => (result === 'conflict' ? result : result.status));
    expect(statuses.sort()).toEqual(['already-revoked', 'revoked']);
    const stored = await readDevice(db, orgA, device.id);
    expect(stored?.version).toBe(2);
    for (const result of results) {
      expect(result).toMatchObject({ device: stored });
    }
  });

  it('IAM-D02 TC6 lists only the devices of the organisation, by state', async () => {
    const mine = await enrol(orgA);
    const gone = await enrol(orgA, null);
    await enrol(orgB);
    await revokeDevice(db, {
      organizationId: orgA,
      id: gone.device.id,
      expectedVersion: 1,
      revokedBy: 'admin-1',
    });
    expect((await listDevices(db, orgA, 'all')).map((d) => d.id).sort()).toEqual(
      [mine.device.id, gone.device.id].sort(),
    );
    expect((await listDevices(db, orgA, 'active')).map((d) => d.id)).toEqual([mine.device.id]);
    expect((await listDevices(db, orgA, 'revoked')).map((d) => d.id)).toEqual([gone.device.id]);
  });
});
