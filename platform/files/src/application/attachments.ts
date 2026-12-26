import { z } from 'zod';
import { appendAudit } from '@loomtiq/audit';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  executeWrite,
  stampInsert,
  stampUpdate,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type WriteCaller,
  type WriteCommand,
} from '@loomtiq/write';
import {
  attachRows,
  findForRecord,
  findUnattachedOf,
  findUploadedBy,
  insertAttachment,
  listForRecord,
  listForRecords,
  settleAttachment,
  type AttachmentRow,
  type RecordRef,
} from '../../infra/repository';
import { buildObjectKey, parseObjectKey, type ObjectKey } from '../keys';
import {
  isContentTypeAllowed,
  normalizeContentType,
  resolveExpiry,
  type UploadPolicy,
} from '../policy';
import type { ObjectPresigner, ObjectStorage, PresignedRequest, ScanHook } from '../ports';

export const FILES_MODULE = 'files';
const ENTITY = 'attachment';
const FOLDER = 'attachments';

export const fileNotUploaded = 'The file has not been uploaded yet.';
export const fileRejected = 'The uploaded file was rejected.';
export const attachmentsNotAttachable =
  'Each attachment must be one you uploaded, finished uploading, and not yet used.';
const sizeOrTypeMismatch = 'The stored file does not match its declared size or type.';

/** The scan hook could not decide. The upload stays pending, so the call can be repeated. */
export class FileScanUnavailableError extends Error {
  constructor(reason: string) {
    super(`The upload could not be scanned: ${reason}`);
    this.name = 'FileScanUnavailableError';
  }
}

export interface FilesDeps {
  storage: ObjectStorage;
  presigner: ObjectPresigner;
  /** Required. An upload becomes `available` only when this returns `clean`. */
  scanHook: ScanHook;
  policy: UploadPolicy;
  newId?: () => string;
}

/** What a client sees of a finished upload. */
export interface AttachmentView {
  attachmentId: string;
  name: string;
  size: number;
  contentType: string;
}

export interface UploadTicket {
  uploadId: string;
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  /** ISO 8601 UTC. */
  expiresAt: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function toView(row: AttachmentRow): AttachmentView {
  return {
    attachmentId: row.id,
    name: row.name,
    size: row.sizeBytes,
    contentType: row.contentType,
  };
}

function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

function notFound(): WriteError {
  return new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
}

function requestSchema(policy: UploadPolicy) {
  return z.object({
    name: z.string().trim().min(1, 'Enter a file name.').max(255, 'The file name is too long.'),
    contentType: z.string().refine((value) => isContentTypeAllowed(policy, value), {
      message: 'This file type is not allowed.',
    }),
    size: z
      .number()
      .int('The size must be a whole number of bytes.')
      .positive('The file is empty.')
      .max(
        policy.maxSizeBytes,
        `The file is larger than the limit of ${policy.maxSizeBytes} bytes.`,
      ),
  });
}

type RequestInput = z.infer<ReturnType<typeof requestSchema>>;
type UploadRecord = AttachmentRow & { presigned?: PresignedRequest };

function auditRow(
  action: AuditedRow['action'],
  row: AttachmentRow,
  fields: AuditedRow['fields'],
): AuditedRow {
  return { entity: ENTITY, entityId: row.id, action, branchId: null, fields };
}

function requestCommand(deps: FilesDeps): WriteCommand<RequestInput, UploadRecord> {
  const newId = deps.newId ?? uuidv7;
  return {
    module: FILES_MODULE,
    entity: ENTITY,
    permission: { kind: 'authenticated' },
    schema: requestSchema(deps.policy),
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp, auth }) => {
      const id = newId();
      const contentType = normalizeContentType(input.contentType);
      const key = buildObjectKey({
        tenantId: auth.tenantId,
        folders: [FOLDER],
        fileId: id,
        fileName: input.name,
      });
      const row = await insertAttachment(tx, {
        id,
        ...stampInsert(stamp),
        name: input.name,
        contentType,
        sizeBytes: input.size,
        storageKey: key,
        status: 'pending',
      });
      const presigned = await deps.presigner.presignUpload({
        key,
        contentType,
        contentLength: input.size,
        expiresInSeconds: resolveExpiry(deps.policy),
        upload: { id, tenantId: auth.tenantId, userId: auth.userId },
      });
      return { ...row, presigned };
    },
    auditedRows: (_session, record) => [
      auditRow('insert', record, [
        { field: 'name', after: record.name },
        { field: 'content_type', after: record.contentType },
        { field: 'size_bytes', after: record.sizeBytes },
        { field: 'status', after: record.status },
      ]),
    ],
    toData: (record): UploadTicket => {
      if (!record.presigned) {
        throw new Error('The upload record has no pre-signed request.');
      }
      return {
        uploadId: record.id,
        url: record.presigned.url,
        method: 'PUT',
        headers: record.presigned.headers,
        expiresAt: record.presigned.expiresAt.toISOString(),
      };
    },
  };
}

/**
 * Step 1 of the upload. Checks the declared size and type before anything is stored (WRITE-001),
 * records a pending attachment for the signed-in user and returns the pre-signed PUT.
 */
export async function requestUpload(
  caller: WriteCaller,
  deps: FilesDeps,
  body: unknown,
): Promise<{ data: UploadTicket }> {
  const result = await executeWrite(caller, requestCommand(deps), body);
  return { data: result.data as UploadTicket };
}

const completeSchema = z.object({ uploadId: z.string().uuid() });
type CompleteInput = z.infer<typeof completeSchema>;
type Settled = AttachmentView & { status: AttachmentRow['status'] };

function completeCommand(
  deps: FilesDeps,
  userId: string,
  version: number,
): WriteCommand<CompleteInput, AttachmentRow> {
  return {
    module: FILES_MODULE,
    entity: ENTITY,
    permission: { kind: 'authenticated' },
    schema: completeSchema,
    expectedVersion: () => version,
    load: (tx, input) => findUploadedBy(tx, userId, input.uploadId),
    write: async ({ tx, existing, stamp }) => {
      if (!existing) {
        throw notFound();
      }
      const key = parseObjectKey(existing.storageKey, existing.tenantId);
      const head = await deps.storage.head(key);
      if (!head) {
        throw invalid('upload', fileNotUploaded);
      }
      let final: { status: 'available' | 'rejected'; reason: string | null };
      if (
        head.size !== existing.sizeBytes ||
        normalizeContentType(head.contentType) !== existing.contentType
      ) {
        final = { status: 'rejected', reason: sizeOrTypeMismatch };
      } else {
        const verdict = await deps.scanHook.scan({
          tenantId: existing.tenantId,
          fileId: existing.id,
          key,
          contentType: existing.contentType,
          size: head.size,
          read: async () => (await deps.storage.get(key))?.body ?? new Uint8Array(),
        });
        if (verdict.verdict === 'error') {
          throw new FileScanUnavailableError(verdict.reason);
        }
        final =
          verdict.verdict === 'clean'
            ? { status: 'available', reason: null }
            : { status: 'rejected', reason: verdict.reason };
      }
      if (final.status === 'rejected') {
        await deps.storage.delete(key);
      }
      const settled = await settleAttachment(tx, existing.id, {
        status: final.status,
        rejectionReason: final.reason,
        ...stampUpdate(stamp),
      });
      return settled ?? 'conflict';
    },
    auditedRows: (_session, record) => [
      auditRow('update', record, [
        { field: 'status', before: 'pending', after: record.status },
        ...(record.rejectionReason
          ? [{ field: 'rejection_reason', after: record.rejectionReason }]
          : []),
      ]),
    ],
    toData: (record): Settled => ({ ...toView(record), status: record.status }),
  };
}

/**
 * Step 3 of the upload. Only the user who started it can complete it; anyone else, in this
 * tenant or another, gets WRITE-002. Confirms the object exists and matches what was declared,
 * runs the scan hook and returns the attachment. A rejected upload is WRITE-001 after the
 * rejection is stored. Completing an upload that is already available returns it again.
 */
export async function completeUpload(
  caller: WriteCaller,
  deps: FilesDeps,
  uploadId: string,
): Promise<{ data: AttachmentView }> {
  const current = await withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    UUID.test(uploadId) ? findUploadedBy(tx, caller.auth.userId, uploadId) : Promise.resolve(null),
  );
  if (!current) {
    throw notFound();
  }
  if (current.status === 'available') {
    return { data: toView(current) };
  }
  if (current.status === 'rejected') {
    throw invalid('upload', fileRejected);
  }
  const result = await executeWrite(
    caller,
    completeCommand(deps, caller.auth.userId, current.version),
    { uploadId },
  );
  const { status, ...view } = result.data as Settled;
  if (status === 'rejected') {
    throw invalid('upload', fileRejected);
  }
  return { data: view };
}

/**
 * The user's own attachment that no record refers to yet. Null for anyone else, for another
 * tenant, and once a record refers to it (after that it follows the record's access, which the
 * record's module checks before it calls `listRecordAttachments`).
 */
export async function readUnattached(
  caller: Pick<WriteCaller, 'db' | 'auth' | 'resolver'>,
  attachmentId: string,
): Promise<AttachmentView | null> {
  if (!UUID.test(attachmentId)) {
    return null;
  }
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const row = await findUnattachedOf(tx, caller.auth.userId, attachmentId);
    return row ? toView(row) : null;
  });
}

export interface AttachInput {
  readonly auth: Pick<VerifiedAuthContext, 'userId'>;
  /** The ids the client sent. Order is kept in the result. */
  readonly attachmentIds: readonly string[];
  readonly record: RecordRef;
  readonly now?: Date;
}

/**
 * Attaches uploads to a record. Call it inside the record's own audited write (`executeWrite`),
 * so the attachments and the record commit together. Every id must be an available attachment
 * the caller uploaded that no record refers to yet; otherwise WRITE-001 names `attachments` and
 * nothing is attached. After this the attachment follows the record's access.
 */
export async function attachToRecord(
  tx: AppDatabase,
  input: AttachInput,
): Promise<AttachmentView[]> {
  const ids = input.attachmentIds;
  if (new Set(ids).size !== ids.length || ids.some((id) => !UUID.test(id))) {
    throw invalid('attachments', attachmentsNotAttachable);
  }
  if (ids.length === 0) {
    return [];
  }
  const rows = await attachRows(tx, {
    userId: input.auth.userId,
    ids,
    record: input.record,
    at: input.now ?? new Date(),
  });
  if (rows.length !== ids.length) {
    throw invalid('attachments', attachmentsNotAttachable);
  }
  for (const row of rows) {
    await appendAudit(tx, {
      module: FILES_MODULE,
      entity: ENTITY,
      entityId: row.id,
      action: 'update',
      branchId: null,
      fields: [
        { field: 'record_module', after: input.record.module },
        { field: 'record_entity', after: input.record.entity },
        { field: 'record_id', after: input.record.id },
      ],
    });
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => toView(byId.get(id) as AttachmentRow));
}

/**
 * The attachments of a record. The record's module calls this after it has checked that the
 * caller may see the record: this function does not check record access.
 */
export async function listRecordAttachments(
  tx: AppDatabase,
  record: RecordRef,
): Promise<AttachmentView[]> {
  return (await listForRecord(tx, record)).map(toView);
}

/**
 * The attachments of many records of one entity, by record id, read in one statement. Every id
 * asked for has a list. Like `listRecordAttachments` it does not check access to the records.
 */
export async function listAttachmentsOfRecords(
  tx: AppDatabase,
  owner: Omit<RecordRef, 'id'>,
  recordIds: readonly string[],
): Promise<ReadonlyMap<string, readonly AttachmentView[]>> {
  const viewsByRecord = new Map<string, AttachmentView[]>(recordIds.map((id) => [id, []]));
  const readableIds = recordIds.filter((id) => UUID.test(id));
  if (readableIds.length === 0) {
    return viewsByRecord;
  }
  for (const row of await listForRecords(tx, owner, readableIds)) {
    if (row.recordId !== null) {
      viewsByRecord.get(row.recordId)?.push(toView(row));
    }
  }
  return viewsByRecord;
}

/** What a download needs to read an attachment back: its key and how to present it. */
export interface AttachmentFile {
  readonly key: ObjectKey;
  readonly name: string;
  readonly size: number;
  readonly contentType: string;
}

/**
 * One available attachment of a record, for a download. Like `listRecordAttachments` it does not
 * check access to the record: the record's module does that first. An id that belongs to another
 * record, or is not available, is null.
 */
export async function openRecordAttachment(
  tx: AppDatabase,
  record: RecordRef,
  attachmentId: string,
): Promise<AttachmentFile | null> {
  if (!UUID.test(attachmentId)) {
    return null;
  }
  const row = await findForRecord(tx, record, attachmentId);
  if (!row) {
    return null;
  }
  return {
    key: parseObjectKey(row.storageKey, row.tenantId),
    name: row.name,
    size: row.sizeBytes,
    contentType: row.contentType,
  };
}
