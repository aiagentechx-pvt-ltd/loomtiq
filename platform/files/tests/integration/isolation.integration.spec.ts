import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { defineTenantIsolation, type SeededTenant } from '@loomtiq/testing';
import { insertAttachment } from '../../infra/repository';
import { attachment } from '../../infra/schema';

function row(tenant: SeededTenant, tenantId = tenant.id) {
  const id = uuidv7();
  const actor = tenant.users.corporate.id;
  const now = new Date();
  return {
    id,
    tenantId,
    createdBy: actor,
    createdAt: now,
    updatedBy: actor,
    updatedAt: now,
    version: 1,
    name: 'scan.pdf',
    contentType: 'application/pdf',
    sizeBytes: 10,
    storageKey: `${tenantId}/attachments/${id}.pdf`,
    status: 'pending',
  };
}

defineTenantIsolation({
  name: 'files.attachment',
  schema: 'files',
  table: 'attachment',
  ownership: 'tenant',
  insertOwn: async (tx, tenant) => (await insertAttachment(tx, row(tenant))).id,
  readById: async (tx, id) => {
    const [found] = await tx.select().from(attachment).where(eq(attachment.id, id));
    return found;
  },
  updateById: async (tx: AppDatabase, id) =>
    (
      await tx
        .update(attachment)
        .set({ name: 'renamed.pdf' })
        .where(eq(attachment.id, id))
        .returning({ id: attachment.id })
    ).length,
  async insertForeign(tx, actor, victim) {
    await insertAttachment(tx, row(actor, victim.id));
  },
});
