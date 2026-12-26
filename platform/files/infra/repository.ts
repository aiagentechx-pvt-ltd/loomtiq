import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { attachment } from './schema';

export type AttachmentRow = typeof attachment.$inferSelect;
export type NewAttachmentRow = typeof attachment.$inferInsert;

export interface RecordRef {
  readonly module: string;
  readonly entity: string;
  readonly id: string;
}

export async function insertAttachment(
  tx: AppDatabase,
  row: NewAttachmentRow,
): Promise<AttachmentRow> {
  const [inserted] = await tx.insert(attachment).values(row).returning();
  if (!inserted) {
    throw new Error('The attachment row was not stored.');
  }
  return inserted;
}

/** A row the user uploaded, attached or not. Row-level security already limits it to the tenant. */
export async function findUploadedBy(
  tx: AppDatabase,
  userId: string,
  id: string,
): Promise<AttachmentRow | null> {
  const [row] = await tx
    .select()
    .from(attachment)
    .where(and(eq(attachment.id, id), eq(attachment.createdBy, userId)));
  return row ?? null;
}

/** Visible to its uploader only, and only until a record refers to it. */
export async function findUnattachedOf(
  tx: AppDatabase,
  userId: string,
  id: string,
): Promise<AttachmentRow | null> {
  const [row] = await tx
    .select()
    .from(attachment)
    .where(
      and(eq(attachment.id, id), eq(attachment.createdBy, userId), isNull(attachment.recordId)),
    );
  return row ?? null;
}

export async function listForRecord(tx: AppDatabase, ref: RecordRef): Promise<AttachmentRow[]> {
  return listForRecords(tx, ref, [ref.id]);
}

/** The attachments of several records of one entity, in the order they were created. */
export async function listForRecords(
  tx: AppDatabase,
  { module, entity }: Omit<RecordRef, 'id'>,
  ids: readonly string[],
): Promise<AttachmentRow[]> {
  return tx
    .select()
    .from(attachment)
    .where(
      and(
        eq(attachment.recordModule, module),
        eq(attachment.recordEntity, entity),
        inArray(attachment.recordId, [...ids]),
      ),
    )
    .orderBy(attachment.createdAt, attachment.id);
}

export interface CompletionPatch {
  readonly status: 'available' | 'rejected';
  readonly rejectionReason: string | null;
  readonly updatedBy: string;
  readonly updatedAt: Date;
  readonly version: number;
}

/** Moves a pending row to its final state. Returns null when the row is no longer pending. */
export async function settleAttachment(
  tx: AppDatabase,
  id: string,
  patch: CompletionPatch,
): Promise<AttachmentRow | null> {
  const [row] = await tx
    .update(attachment)
    .set(patch)
    .where(and(eq(attachment.id, id), eq(attachment.status, 'pending')))
    .returning();
  return row ?? null;
}

/**
 * Attaches the uploader's own, available, unattached rows to a record in one statement. A row
 * that fails any of those conditions is left out of the result, so the caller compares counts.
 */
export async function attachRows(
  tx: AppDatabase,
  input: { userId: string; ids: readonly string[]; record: RecordRef; at: Date },
): Promise<AttachmentRow[]> {
  return tx
    .update(attachment)
    .set({
      recordModule: input.record.module,
      recordEntity: input.record.entity,
      recordId: input.record.id,
      updatedBy: input.userId,
      updatedAt: input.at,
      version: sql`${attachment.version} + 1`,
    })
    .where(
      and(
        inArray(attachment.id, [...input.ids]),
        eq(attachment.createdBy, input.userId),
        eq(attachment.status, 'available'),
        isNull(attachment.recordId),
      ),
    )
    .returning();
}

/** One available attachment of a record, or null when the id belongs to another record or none. */
export async function findForRecord(
  tx: AppDatabase,
  ref: RecordRef,
  id: string,
): Promise<AttachmentRow | null> {
  const [row] = await tx
    .select()
    .from(attachment)
    .where(
      and(
        eq(attachment.id, id),
        eq(attachment.recordModule, ref.module),
        eq(attachment.recordEntity, ref.entity),
        eq(attachment.recordId, ref.id),
        eq(attachment.status, 'available'),
      ),
    );
  return row ?? null;
}
