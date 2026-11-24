import { sql } from 'drizzle-orm';
import { check, index, integer, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

/** Postgres schema `files`. Metadata for objects held in storage (technical plan D20). */
export const files = moduleSchema('files');

/**
 * One uploaded file. Tenant-owned. `created_by` is the uploader: the row is visible to that
 * user only until a record refers to it (`record_*` set). The object itself is in storage under
 * `storage_key`, which starts with the tenant id. `pending` waits for the client's upload and the
 * scan; `rejected` is a size or type mismatch or an infected scan, and its object is deleted.
 */
export const attachment = files.table(
  'attachment',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    name: text('name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageKey: text('storage_key').notNull(),
    status: text('status').notNull().default('pending'),
    rejectionReason: text('rejection_reason'),
    /** The record that refers to this file, such as `support` / `ticket`. All three are null until then. */
    recordModule: text('record_module'),
    recordEntity: text('record_entity'),
    recordId: uuid('record_id'),
  },
  (table) => [
    uniqueIndex('attachment_tenant_storage_key_uidx').on(table.tenantId, table.storageKey),
    index('attachment_record_idx').on(
      table.tenantId,
      table.recordModule,
      table.recordEntity,
      table.recordId,
    ),
    index('attachment_uploader_idx').on(table.tenantId, table.createdBy),
    check('attachment_status', sql`${table.status} in ('pending', 'available', 'rejected')`),
    check('attachment_size_positive', sql`${table.sizeBytes} > 0`),
    check('attachment_name_not_blank', sql`char_length(btrim(${table.name})) > 0`),
    check(
      'attachment_key_in_tenant',
      sql`left(${table.storageKey}, 37) = ${table.tenantId}::text || '/'`,
    ),
    check(
      'attachment_record_whole',
      sql`(${table.recordModule} is null and ${table.recordEntity} is null and ${table.recordId} is null)
        or (${table.recordModule} is not null and ${table.recordEntity} is not null and ${table.recordId} is not null)`,
    ),
    check(
      'attachment_record_needs_available',
      sql`${table.recordId} is null or ${table.status} = 'available'`,
    ),
  ],
);
