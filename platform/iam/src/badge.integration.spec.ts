import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  BadgeError,
  findBadgeUser,
  hashBadgePayload,
  issueBadge,
  readBadge,
  revokeBadge,
} from './badge.js';
import type { IamDatabase } from './db.js';
import { savePolicyLevel } from './policy.js';
import { openIntegrationDatabase } from './integration-database.js';
import { badge, login, organization, user } from './schema.js';

describe('badge storage (integration)', () => {
  let db: IamDatabase;
  let close: () => Promise<void>;
  let orgA: string;
  let orgB: string;

  async function makeOrganization(): Promise<string> {
    const id = randomUUID();
    await db
      .insert(organization)
      .values({ id, name: `Badge ${id}`, slug: `badge-${id}`, createdAt: new Date() });
    return id;
  }

  async function makePerson(organizationId: string): Promise<string> {
    const id = randomUUID();
    await db.insert(user).values({ id, name: 'Asha', email: `${id}@badge.invalid` });
    await db
      .insert(login)
      .values({ userId: id, organizationId, loginId: `EMP-${id}`, loginKey: `emp-${id}` });
    return id;
  }

  const issue = (organizationId: string, userId: string) =>
    issueBadge(db, { organizationId, userId, issuedBy: 'admin-1' });

  const activeBadges = (userId: string) =>
    db
      .select()
      .from(badge)
      .where(and(eq(badge.userId, userId), eq(badge.organizationId, orgA)))
      .then((rows) => rows.filter((row) => row.revokedAt === null));

  beforeAll(async () => {
    ({ db, close } = await openIntegrationDatabase());
  });

  beforeEach(async () => {
    [orgA, orgB] = await Promise.all([makeOrganization(), makeOrganization()]);
  });

  // Only the organisations this test created. The cascade removes their logins and badges.
  afterEach(async () => {
    await Promise.all(
      [orgA, orgB].map((id) => db.delete(organization).where(eq(organization.id, id))),
    );
  });

  afterAll(() => close());

  it('IAM-D03 TC1 returns the payload once and stores only its hash', async () => {
    const userId = await makePerson(orgA);
    const issued = await issue(orgA, userId);
    const [row] = await db.select().from(badge).where(eq(badge.id, issued.badgeId));
    expect(row?.tokenHash).toBe(hashBadgePayload(issued.qrPayload));
    expect(JSON.stringify(row)).not.toContain(issued.qrPayload);
    expect(JSON.stringify(row)).not.toContain(issued.qrPayload.slice('lq1.'.length));
    expect(issued.qrPayload.startsWith('lq1.')).toBe(true);
    expect(issued.userId).toBe(userId);
    // The default lifetime is 365 days.
    expect(issued.expiresAt?.getTime()).toBe(issued.issuedAt.getTime() + 365 * 24 * 60 * 60 * 1000);
    expect(await readBadge(db, { organizationId: orgA, userId })).toEqual({
      badgeId: issued.badgeId,
      issuedAt: row?.issuedAt,
      expiresAt: row?.expiresAt,
    });
    expect(JSON.stringify(await readBadge(db, { organizationId: orgA, userId }))).not.toContain(
      issued.qrPayload,
    );
  });

  it('IAM-D03 TC9 takes the lifetime from the mobile level of the policy', async () => {
    const userId = await makePerson(orgA);
    await savePolicyLevel(db, {
      organizationId: orgA,
      application: 'mobile',
      patch: { 'badge.lifetimeDays': 90 },
      expectedVersion: 0,
      updatedBy: 'admin-1',
    });
    const issued = await issue(orgA, userId);
    expect(issued.expiresAt?.getTime()).toBe(issued.issuedAt.getTime() + 90 * 24 * 60 * 60 * 1000);
  });

  it('IAM-D03 TC2 stops the old token at once when a new one is issued', async () => {
    const userId = await makePerson(orgA);
    const first = await issue(orgA, userId);
    const second = await issue(orgA, userId);
    expect(await findBadgeUser(db, { organizationId: orgA, token: first.qrPayload })).toBeNull();
    expect(await findBadgeUser(db, { organizationId: orgA, token: second.qrPayload })).toEqual({
      userId,
      badgeId: second.badgeId,
    });
    expect((await activeBadges(userId)).map((row) => row.id)).toEqual([second.badgeId]);
    const [replaced] = await db.select().from(badge).where(eq(badge.id, first.badgeId));
    expect(replaced?.revokedBy).toBe('admin-1');
  });

  it('IAM-D03 TC3 leaves one active badge when two are issued at once', async () => {
    const userId = await makePerson(orgA);
    const results = await Promise.allSettled([issue(orgA, userId), issue(orgA, userId)]);
    expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
    expect(await activeBadges(userId)).toHaveLength(1);
  });

  it('IAM-D03 TC4 finds nobody for an expired, revoked, unknown or disabled-login token', async () => {
    const lookup = (token: string) => findBadgeUser(db, { organizationId: orgA, token });

    const expiredUser = await makePerson(orgA);
    const expired = await issue(orgA, expiredUser);
    await db
      .update(badge)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(badge.id, expired.badgeId));
    expect(await lookup(expired.qrPayload)).toBeNull();
    expect(await readBadge(db, { organizationId: orgA, userId: expiredUser })).toBeNull();
    const reissued = await issue(orgA, expiredUser);
    expect((await lookup(reissued.qrPayload))?.userId).toBe(expiredUser);
    expect(await activeBadges(expiredUser)).toHaveLength(1);

    const revokedUser = await makePerson(orgA);
    const revoked = await issue(orgA, revokedUser);
    expect(
      await revokeBadge(db, { organizationId: orgA, badgeId: revoked.badgeId, revokedBy: 'a' }),
    ).toBe('revoked');
    expect(await lookup(revoked.qrPayload)).toBeNull();

    expect(await lookup('lq1.never-issued')).toBeNull();

    const disabledUser = await makePerson(orgA);
    const disabled = await issue(orgA, disabledUser);
    expect((await lookup(disabled.qrPayload))?.userId).toBe(disabledUser);
    await db.update(login).set({ disabledAt: new Date() }).where(eq(login.userId, disabledUser));
    expect(await lookup(disabled.qrPayload)).toBeNull();
  });

  it('IAM-D03 TC5 does not find a badge of another organisation', async () => {
    const userId = await makePerson(orgA);
    const issued = await issue(orgA, userId);
    expect(await findBadgeUser(db, { organizationId: orgB, token: issued.qrPayload })).toBeNull();
    expect(await readBadge(db, { organizationId: orgB, userId })).toBeNull();
    expect(
      await revokeBadge(db, { organizationId: orgB, badgeId: issued.badgeId, revokedBy: 'b' }),
    ).toBe('not-live');
    expect(
      (await findBadgeUser(db, { organizationId: orgA, token: issued.qrPayload }))?.userId,
    ).toBe(userId);
  });

  it('IAM-D03 TC7 revokes only the badge that is still live', async () => {
    const userId = await makePerson(orgA);
    const first = await issue(orgA, userId);
    const second = await issue(orgA, userId);
    expect(
      await revokeBadge(db, { organizationId: orgA, badgeId: first.badgeId, revokedBy: 'a' }),
    ).toBe('not-live');
    expect((await readBadge(db, { organizationId: orgA, userId }))?.badgeId).toBe(second.badgeId);
    expect(
      await findBadgeUser(db, { organizationId: orgA, token: second.qrPayload }),
    ).not.toBeNull();

    expect(
      await revokeBadge(db, { organizationId: orgA, badgeId: second.badgeId, revokedBy: 'a' }),
    ).toBe('revoked');
    expect(
      await revokeBadge(db, { organizationId: orgA, badgeId: second.badgeId, revokedBy: 'b' }),
    ).toBe('not-live');
    const [row] = await db.select().from(badge).where(eq(badge.id, second.badgeId));
    expect(row?.revokedBy).toBe('a');
    expect(await readBadge(db, { organizationId: orgA, userId })).toBeNull();
  });

  it('IAM-D03 TC8 refuses a person who is not in the organisation', async () => {
    const userId = await makePerson(orgB);
    await expect(issue(orgA, userId)).rejects.toBeInstanceOf(BadgeError);
    expect(await readBadge(db, { organizationId: orgB, userId })).toBeNull();
  });
});
