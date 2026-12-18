import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { createDatabase, type IamDatabase } from './db.js';
import { ensureDatabase } from './ensure-database.sql-escape.js';
import { migrateIam } from './migrate.js';
import { PolicyError, readPolicyLevel, resolvePolicy, savePolicyLevel } from './policy.js';
import { organization, policy } from './schema.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

describe('policy storage (integration)', () => {
  let db: IamDatabase;
  let pool: Pool;
  let stop: () => Promise<void> = async () => undefined;
  let orgA: string;
  let orgB: string;

  async function makeOrganization(): Promise<string> {
    const id = randomUUID();
    await db
      .insert(organization)
      .values({ id, name: `Policy ${id}`, slug: `policy-${id}`, createdAt: new Date() });
    return id;
  }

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
    orgA = await makeOrganization();
    orgB = await makeOrganization();
  });

  afterAll(async () => {
    // Only the organisations this run created. The cascade removes their policy rows.
    for (const id of [orgA, orgB]) {
      if (id) {
        await db.delete(organization).where(eq(organization.id, id));
      }
    }
    await pool.end();
    await stop();
  });

  const save = (
    organizationId: string,
    application: string | null,
    patch: Parameters<typeof savePolicyLevel>[1]['patch'],
    expectedVersion: number,
  ) =>
    savePolicyLevel(db, {
      organizationId,
      application,
      patch,
      expectedVersion,
      updatedBy: 'EMP-1',
    });

  it('resolves to the defaults for a customer with no rows', async () => {
    const effective = await resolvePolicy(db, orgA, 'web');
    expect(effective.resolved.idleMinutes).toEqual({ value: 5, source: 'default' });
    expect(effective.level.version).toBe(0);
  });

  it('resolves application, then customer, then default, and a null removes an override', async () => {
    const customer = await save(
      orgA,
      null,
      { idleMinutes: 15, absoluteHours: 8, 'floor.recentCount': 2 },
      0,
    );
    expect(customer).not.toBe('conflict');
    const application = await save(orgA, 'mobile', { 'floor.recentCount': 5 }, 0);
    expect(application).not.toBe('conflict');

    const mobile = await resolvePolicy(db, orgA, 'mobile');
    expect(mobile.resolved['floor.recentCount']).toEqual({ value: 5, source: 'application' });
    expect(mobile.resolved.absoluteHours).toEqual({ value: 8, source: 'customer' });
    expect(mobile.resolved.warnSeconds).toEqual({ value: 60, source: 'default' });
    expect(mobile.values.floor.recentCount).toBe(5);

    const web = await resolvePolicy(db, orgA, 'web');
    expect(web.resolved['floor.recentCount']).toEqual({ value: 2, source: 'customer' });
    expect(web.resolved.idleMinutes).toEqual({ value: 15, source: 'customer' });
    expect(web.level.version).toBe(0);

    const level = await readPolicyLevel(db, orgA, 'mobile');
    const removed = await save(orgA, 'mobile', { 'floor.recentCount': null }, level.version);
    expect(removed).not.toBe('conflict');
    const after = await resolvePolicy(db, orgA, 'mobile');
    expect(after.resolved['floor.recentCount']).toEqual({ value: 2, source: 'customer' });
    expect(after.level.version).toBe(2);
  });

  it('#659 TC1 refuses a value no check reads at the level, and saves one that is read', async () => {
    const org = await makeOrganization();
    for (const application of ['web', 'mobile']) {
      await expect(save(org, application, { idleMinutes: 20 }, 0)).rejects.toMatchObject({
        code: 'value-not-read',
        fields: ['idleMinutes'],
      });
      await expect(save(org, application, { 'password.minLength': 12 }, 0)).rejects.toMatchObject({
        code: 'value-not-read',
        fields: ['password.minLength'],
      });
    }
    expect((await readPolicyLevel(db, org, 'web')).version).toBe(0);
    expect((await readPolicyLevel(db, org, 'mobile')).version).toBe(0);

    const mobile = await save(org, 'mobile', { 'pin.length': 6 }, 0);
    expect(mobile).not.toBe('conflict');
    const customer = await save(org, null, { 'pin.length': 5 }, 0);
    expect(customer).not.toBe('conflict');
    expect((await resolvePolicy(db, org, 'mobile')).values.pin.length).toBe(6);

    const removed = await save(org, 'web', { idleMinutes: null }, 0);
    expect(removed).not.toBe('conflict');
  });

  it('#613 TC3 resolves the floor values set at mobile level with source application', async () => {
    const org = await makeOrganization();
    const saved = await save(
      org,
      'mobile',
      {
        'pin.length': 6,
        'floor.recentShown': false,
        'floor.recentCount': 5,
        'floor.codePinAllowed': false,
        'badge.lifetimeDays': 90,
      },
      0,
    );
    expect(saved).not.toBe('conflict');
    const mobile = await resolvePolicy(db, org, 'mobile');
    expect(mobile.resolved['pin.length']).toEqual({ value: 6, source: 'application' });
    expect(mobile.resolved['floor.recentShown']).toEqual({ value: false, source: 'application' });
    expect(mobile.resolved['floor.recentCount']).toEqual({ value: 5, source: 'application' });
    expect(mobile.resolved['floor.codePinAllowed']).toEqual({
      value: false,
      source: 'application',
    });
    expect(mobile.resolved['badge.lifetimeDays']).toEqual({ value: 90, source: 'application' });
    expect(mobile.values.pin).toEqual({ length: 6 });
    const web = await resolvePolicy(db, org, 'web');
    expect(web.resolved['pin.length']).toEqual({ value: 4, source: 'default' });
  });

  it('refuses a stale version, and a first save that lost the race', async () => {
    const stale = await save(orgA, null, { warnSeconds: 45 }, 0);
    expect(stale).toBe('conflict');
    const current = await readPolicyLevel(db, orgA, null);
    expect(await save(orgA, null, { warnSeconds: 45 }, current.version)).not.toBe('conflict');
    expect(await save(orgA, null, { warnSeconds: 50 }, current.version)).toBe('conflict');
    expect((await resolvePolicy(db, orgA)).resolved.warnSeconds.value).toBe(45);
  });

  it('refuses a value out of range and an unknown application', async () => {
    await expect(save(orgA, null, { idleMinutes: 0 }, 0)).rejects.toBeInstanceOf(PolicyError);
    await expect(save(orgA, 'kiosk', { idleMinutes: 5 }, 0)).rejects.toBeInstanceOf(PolicyError);
    await expect(resolvePolicy(db, orgA, 'kiosk')).rejects.toBeInstanceOf(PolicyError);
  });

  it('refuses an organisation that does not exist', async () => {
    await expect(save(randomUUID(), null, { idleMinutes: 5 }, 0)).rejects.toMatchObject({
      code: 'organisation-missing',
    });
  });

  it('keeps one organisation from reading or changing another', async () => {
    // orgA has overrides from the tests above; orgB has none.
    const readB = await resolvePolicy(db, orgB, 'web');
    expect(readB.resolved.idleMinutes).toEqual({ value: 5, source: 'default' });
    expect((await readPolicyLevel(db, orgB, null)).version).toBe(0);

    const levelA = await readPolicyLevel(db, orgA, null);
    // Saving at B with A's version is a first save at B, never a change to A's row.
    expect(await save(orgB, null, { idleMinutes: 99 }, levelA.version)).toBe('conflict');
    expect(await save(orgB, null, { idleMinutes: 99 }, 0)).not.toBe('conflict');

    const afterA = await readPolicyLevel(db, orgA, null);
    expect(afterA.overrides.idleMinutes).toBe(15);
    expect(afterA.version).toBe(levelA.version);
    expect((await resolvePolicy(db, orgB)).resolved.idleMinutes).toEqual({
      value: 99,
      source: 'customer',
    });
    expect((await resolvePolicy(db, orgA)).resolved.idleMinutes.value).toBe(15);

    const rows = await db.select().from(policy).where(eq(policy.organizationId, orgB));
    expect(rows).toHaveLength(1);
  });
});
