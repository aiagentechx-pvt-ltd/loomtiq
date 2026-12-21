import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import {
  defineTenantIsolation,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import type { WriteStamp } from '@loomtiq/write';
import {
  insertBranchAccessRequest,
  insertPasswordIssue,
  insertUser,
} from '../../infra/repository';
import {
  appUser,
  branchAccessRequest,
  passwordIssue,
  pushDevice,
  userPreference,
} from '../../infra/schema';

function stampOf(tenant: SeededTenant): WriteStamp {
  return {
    tenantId: tenant.id,
    actorId: tenant.users.corporate.id,
    at: new Date(),
    version: 1,
  };
}

defineTenantIsolation({
  name: 'access.password_issue',
  schema: 'access',
  table: 'password_issue',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const userId = uuidv7();
    await insertUser(tx, { tenantId: tenant.id, userId, loginId: `E-${userId}` });
    const row = await insertPasswordIssue(tx, {
      userId,
      reason: 'first',
      checkedBy: 'Desk Dev',
      checkMethod: 'id-card-seen',
      checkedAt: new Date(),
      stamp: stampOf(tenant),
    });
    return row.id;
  },
  async readById(tx, id) {
    const rows = await tx.select().from(passwordIssue).where(eq(passwordIssue.id, id));
    return rows[0];
  },
  async updateById(tx, id) {
    const rows = await tx
      .update(passwordIssue)
      .set({ checkedBy: 'Changed' })
      .where(eq(passwordIssue.id, id))
      .returning({ id: passwordIssue.id });
    return rows.length;
  },
  async insertForeign(tx, _actor, victim) {
    await tx.insert(passwordIssue).values({
      userId: uuidv7(),
      reason: 'first',
      checkedBy: 'Desk Dev',
      checkMethod: 'id-card-seen',
      checkedAt: new Date(),
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
    });
  },
} satisfies TenantIsolationSubject);

defineTenantIsolation({
  name: 'access.app_user',
  schema: 'access',
  table: 'app_user',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const userId = uuidv7();
    // The same employee code in two tenants is two users: the unique index is per tenant.
    await insertUser(tx, { tenantId: tenant.id, userId, loginId: 'SHARED-CODE' });
    return userId;
  },
  async readById(tx, id) {
    const rows = await tx.select().from(appUser).where(eq(appUser.id, id));
    return rows[0];
  },
  async updateById(tx, id) {
    const rows = await tx
      .update(appUser)
      .set({ displayName: 'Changed' })
      .where(eq(appUser.id, id))
      .returning({ id: appUser.id });
    return rows.length;
  },
  async insertForeign(tx, _actor, victim) {
    await insertUser(tx, { tenantId: victim.id, userId: uuidv7(), loginId: 'FOREIGN-1' });
  },
} satisfies TenantIsolationSubject);

defineTenantIsolation({
  name: 'access.branch_access_request',
  schema: 'access',
  table: 'branch_access_request',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const userId = uuidv7();
    await insertUser(tx, { tenantId: tenant.id, userId, loginId: `E-${userId}` });
    const row = await insertBranchAccessRequest(tx, {
      userId,
      branchText: 'Riverside plant',
      note: null,
      stamp: stampOf(tenant),
    });
    return row.id;
  },
  async readById(tx, id) {
    const rows = await tx.select().from(branchAccessRequest).where(eq(branchAccessRequest.id, id));
    return rows[0];
  },
  async updateById(tx, id) {
    const rows = await tx
      .update(branchAccessRequest)
      .set({ note: 'Changed' })
      .where(eq(branchAccessRequest.id, id))
      .returning({ id: branchAccessRequest.id });
    return rows.length;
  },
  async insertForeign(tx, _actor, victim) {
    await tx.insert(branchAccessRequest).values({
      userId: uuidv7(),
      branchText: 'Riverside plant',
      sentAt: new Date(),
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
    });
  },
} satisfies TenantIsolationSubject);

defineTenantIsolation({
  name: 'access.user_preference',
  schema: 'access',
  table: 'user_preference',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const userId = uuidv7();
    await insertUser(tx, { tenantId: tenant.id, userId, loginId: `E-${userId}` });
    const id = uuidv7();
    await tx.insert(userPreference).values({
      id,
      userId,
      preferences: { startOn: 'home' },
      tenantId: tenant.id,
      createdBy: tenant.users.corporate.id,
      updatedBy: tenant.users.corporate.id,
    });
    return id;
  },
  async readById(tx, id) {
    const rows = await tx.select().from(userPreference).where(eq(userPreference.id, id));
    return rows[0];
  },
  async updateById(tx, id) {
    const rows = await tx
      .update(userPreference)
      .set({ preferences: { startOn: 'changed' } })
      .where(eq(userPreference.id, id))
      .returning({ id: userPreference.id });
    return rows.length;
  },
  async insertForeign(tx, _actor, victim) {
    await tx.insert(userPreference).values({
      userId: uuidv7(),
      preferences: {},
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
    });
  },
} satisfies TenantIsolationSubject);

defineTenantIsolation({
  name: 'access.push_device',
  schema: 'access',
  table: 'push_device',
  ownership: 'tenant',
  async insertOwn(tx, tenant) {
    const userId = uuidv7();
    await insertUser(tx, { tenantId: tenant.id, userId, loginId: `E-${userId}` });
    const id = uuidv7();
    await tx.insert(pushDevice).values({
      id,
      userId,
      deviceInstallId: uuidv7(),
      platform: 'android',
      token: 'fcm-token',
      appVersion: '1.0.0',
      tenantId: tenant.id,
      createdBy: tenant.users.corporate.id,
      updatedBy: tenant.users.corporate.id,
    });
    return id;
  },
  async readById(tx, id) {
    const rows = await tx.select().from(pushDevice).where(eq(pushDevice.id, id));
    return rows[0];
  },
  async updateById(tx, id) {
    const rows = await tx
      .update(pushDevice)
      .set({ token: 'changed' })
      .where(eq(pushDevice.id, id))
      .returning({ id: pushDevice.id });
    return rows.length;
  },
  async insertForeign(tx, _actor, victim) {
    await tx.insert(pushDevice).values({
      userId: uuidv7(),
      deviceInstallId: uuidv7(),
      platform: 'android',
      token: 'fcm-token',
      appVersion: '1.0.0',
      tenantId: victim.id,
      createdBy: victim.users.corporate.id,
      updatedBy: victim.users.corporate.id,
    });
  },
} satisfies TenantIsolationSubject);
