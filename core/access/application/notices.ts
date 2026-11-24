import type { AuditField } from '@loomtiq/audit';
import { permissionKey } from '@loomtiq/auth';
import { executeWrite, type WriteCommand } from '@loomtiq/write';
import {
  createNoticeSchema,
  noticeQuerySchema,
  updateNoticeSchema,
  type ApplicationId,
  type CreateNoticeInput,
  type NoticeData,
  type UpdateNoticeInput,
} from '@loomtiq/contracts';
import { noticesEdit, noticesSave, noticesView } from '../domain/permissions';
import {
  caller,
  guard,
  invalid,
  mapIdentity,
  notFound,
  type AdminDeps,
  type AdminPrincipal,
} from './admin';
import type { NoticeRecord } from './identity';

const VIEW_NOTICES = permissionKey(noticesView);
const SAVE_NOTICES = permissionKey(noticesSave);
const EDIT_NOTICES = permissionKey(noticesEdit);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Notice extends Omit<NoticeRecord, 'application'> {
  application: ApplicationId | null;
}

/**
 * The sign-in notices of the signed-in customer in one state, newest start first. The
 * organisation is the signed-in tenant: a caller cannot name another one.
 */
export async function listNotices(
  deps: AdminDeps,
  principal: AdminPrincipal,
  query: unknown,
): Promise<{ data: NoticeData[] }> {
  guard(deps, principal, VIEW_NOTICES);
  const parsed = noticeQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  try {
    const rows = await deps.identity.listNotices({
      organizationId: principal.auth.tenantId,
      state: parsed.data.state,
    });
    return { data: rows.map((row) => toData(toNotice(row))) };
  } catch (error) {
    throw mapIdentity(error);
  }
}

/** Creates a notice. The write is audited with every field after. */
export async function createNotice(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, SAVE_NOTICES);
  return executeWrite(
    caller(deps, principal),
    createCommand(deps, principal.auth.tenantId, principal.loginId),
    body,
  );
}

/**
 * Changes a notice, including ending it by setting `validTo`. A notice is never deleted. The write
 * is audited with each changed field before and after, and a stale `version` is `WRITE-003`.
 */
export async function updateNotice(
  deps: AdminDeps,
  principal: AdminPrincipal,
  id: string,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, EDIT_NOTICES);
  // An id that is not a UUID names no notice, and must not reach the uuid column.
  if (!UUID.test(id)) {
    throw notFound();
  }
  return executeWrite(
    caller(deps, principal),
    updateCommand(deps, principal.auth.tenantId, principal.loginId, id),
    body,
  );
}

function createCommand(
  deps: AdminDeps,
  organizationId: string,
  loginId: string,
): WriteCommand<CreateNoticeInput, Notice> {
  return {
    module: 'access',
    entity: 'notice',
    permission: { kind: 'catalogue', key: SAVE_NOTICES },
    schema: createNoticeSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      try {
        return toNotice(
          await deps.identity.createNotice({
            organizationId,
            ...fieldsOf(session.input),
            createdBy: loginId,
          }),
        );
      } catch (error) {
        throw mapIdentity(error);
      }
    },
    auditedRows: (_session, record) => [
      {
        entity: 'notice',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: noticeChanges(null, record),
      },
    ],
    toData,
  };
}

function updateCommand(
  deps: AdminDeps,
  organizationId: string,
  loginId: string,
  id: string,
): WriteCommand<UpdateNoticeInput, Notice> {
  return {
    module: 'access',
    entity: 'notice',
    permission: { kind: 'catalogue', key: EDIT_NOTICES },
    schema: updateNoticeSchema,
    expectedVersion: (input) => input.version,
    load: async () => {
      try {
        const row = await deps.identity.readNotice({ organizationId, id });
        return row ? toNotice(row) : null;
      } catch (error) {
        throw mapIdentity(error);
      }
    },
    write: async (session) => {
      try {
        const saved = await deps.identity.saveNotice({
          organizationId,
          id,
          ...fieldsOf(session.input),
          expectedVersion: session.input.version,
          updatedBy: loginId,
        });
        return saved === 'conflict' ? saved : toNotice(saved);
      } catch (error) {
        throw mapIdentity(error);
      }
    },
    auditedRows: (session, record) => [
      {
        entity: 'notice',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: noticeChanges(session.existing, record),
      },
    ],
    toData,
  };
}

function fieldsOf(input: CreateNoticeInput) {
  return {
    application: input.application,
    text: input.text,
    validFrom: new Date(input.validFrom),
    validTo: input.validTo === null ? null : new Date(input.validTo),
  };
}

function toNotice(row: NoticeRecord): Notice {
  return { ...row, application: row.application as ApplicationId | null };
}

function toData(record: Notice): NoticeData {
  return {
    id: record.id,
    text: record.text,
    validFrom: record.validFrom.toISOString(),
    validTo: record.validTo === null ? null : record.validTo.toISOString(),
    application: record.application,
    version: record.version,
  };
}

/** One audit field per value that differs; every field on a create. Instants are audited as ISO text. */
function noticeChanges(before: Notice | null, after: Notice): AuditField[] {
  const was = before ? toData(before) : null;
  const now = toData(after);
  const pairs: [string, string | null, string | null][] = [
    ['text', was?.text ?? null, now.text],
    ['valid_from', was?.validFrom ?? null, now.validFrom],
    ['valid_to', was?.validTo ?? null, now.validTo],
    ['application', was?.application ?? null, now.application],
  ];
  return pairs
    .filter(([, previous, next]) => before === null || previous !== next)
    .map(([field, previous, next]) =>
      before === null ? { field, after: next } : { field, before: previous, after: next },
    );
}
