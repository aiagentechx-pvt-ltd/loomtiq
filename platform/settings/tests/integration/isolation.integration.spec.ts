import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { defineTenantIsolation, type SeededTenant } from '@loomtiq/testing';
import { insertValue } from '../../infra/repository';
import { settingValue } from '../../infra/schema';

async function insert(tx: AppDatabase, tenant: SeededTenant, tenantId = tenant.id) {
  const row = await insertValue(
    tx,
    {
      id: uuidv7(),
      groupKey: 'g',
      attributeKey: 'a',
      subjectKey: '',
      scopeUnitId: tenantId,
      scopeLevel: 'tenant',
      value: true,
      locked: false,
      validFrom: '2026-01-01',
    },
    { tenantId, actorId: tenant.users.corporate.id, at: new Date(), version: 1 },
  );
  return row.id;
}

defineTenantIsolation({
  name: 'settings.setting_value',
  schema: 'settings',
  table: 'setting_value',
  ownership: 'tenant',
  insertOwn: (tx, tenant) => insert(tx, tenant),
  readById: async (tx, id) => {
    const [found] = await tx.select().from(settingValue).where(eq(settingValue.id, id));
    return found;
  },
  updateById: async (tx, id) =>
    (
      await tx
        .update(settingValue)
        .set({ locked: true })
        .where(eq(settingValue.id, id))
        .returning({ id: settingValue.id })
    ).length,
  async insertForeign(tx, actor, victim) {
    await insert(tx, actor, victim.id);
  },
});
