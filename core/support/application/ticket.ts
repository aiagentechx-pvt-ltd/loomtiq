import { z } from 'zod';
import { AuthError, AuthErrorCode, permissionKey, type PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  attachToRecord,
  listRecordAttachments,
  openRecordAttachment,
  type AttachmentFile,
  type AttachmentView,
  type RecordRef,
} from '@loomtiq/files';
import { ScopedRecordNotFoundError, withScopedTransaction } from '@loomtiq/tenancy';
import {
  executeWrite,
  fieldsFromIssues,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteCommand,
} from '@loomtiq/write';
import {
  changeTicketStatusSchema,
  createTicketSchema,
  ticketListQuerySchema,
  ticketListSchema,
  ticketSchema,
  type TicketData,
  type TicketListData,
} from '@loomtiq/contracts';
import { readBranch } from '@loomtiq/org';
import { deskEdit, deskView, ticketsSave, ticketsView } from '../domain/permissions';
import {
  findTicket,
  insertHistory,
  insertTicket,
  listHistory,
  listTickets as listTicketRows,
  nextTicketValue,
  updateTicketStatus,
  type HistoryRow,
  type TicketRow,
} from '../infra/repository';
import { writeCaller, type SupportCaller, type SupportWriteDeps } from './deps';
import { invalidField, notFound } from './errors';

const MODULE = 'support';
const ENTITY = 'ticket';
const NUMBER_PREFIX = 'TKT';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The ticket with what the contract shows beside it. `VersionedRecord` fields come from the row. */
interface TicketRecord extends TicketRow {
  readonly history: readonly HistoryRow[];
  readonly attachments: readonly AttachmentView[];
}

const ref = (id: string): RecordRef => ({ module: MODULE, entity: ENTITY, id });

/** The module ids the catalogue knows and what each is called. Internal keys do not count. */
function moduleLabels(catalogue: PermissionCatalogue): Map<string, string> {
  const labels = new Map<string, string>();
  for (const item of catalogue.list()) {
    if (!item.internal && !labels.has(item.module)) {
      labels.set(item.module, item.moduleLabel);
    }
  }
  return labels;
}

function toData(record: TicketRecord, labels: ReadonlyMap<string, string>): TicketData {
  return ticketSchema.parse({
    id: record.id,
    number: record.number,
    employee: { code: record.employeeCode, name: record.employeeName },
    branchId: record.branchId,
    module: record.module,
    moduleLabel: labels.get(record.module) ?? record.module,
    category: record.category,
    description: record.description,
    priority: record.priority,
    status: record.status,
    context: { screen: record.screen, recordRef: record.recordRef, requestId: record.requestId },
    attachments: record.attachments.map((item) => ({
      id: item.attachmentId,
      name: item.name,
      size: item.size,
      contentType: item.contentType,
    })),
    history: record.history.map((entry) => ({
      at: entry.createdAt.toISOString(),
      status: entry.status,
      note: entry.note,
      by: entry.byName,
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    version: record.version,
  });
}

async function loadRecord(tx: AppDatabase, id: string): Promise<TicketRecord | null> {
  const row = await findTicket(tx, id);
  if (!row) {
    return null;
  }
  const history = await listHistory(tx, [id]);
  return { ...row, history, attachments: await listRecordAttachments(tx, ref(id)) };
}

function canSeeAll(permissions: ReadonlySet<string>): boolean {
  return permissions.has(permissionKey(deskView));
}

function missing(key: string): AuthError {
  return new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
}

/** A ticket is the raiser's, or any desk viewer's. Anyone else is told it does not exist. */
function mayRead(caller: SupportCaller, row: Pick<TicketRow, 'createdBy'>): boolean {
  return (
    canSeeAll(caller.permissions) ||
    (caller.permissions.has(permissionKey(ticketsView)) && row.createdBy === caller.auth.userId)
  );
}

/** `YYYY-year` series prefix: `TKT26` or, with a branch, `TKT26/1001`. */
function seriesOf(at: Date, branchCode: string | null): string {
  const year = String(at.getUTCFullYear() % 100).padStart(2, '0');
  return branchCode ? `${NUMBER_PREFIX}${year}/${branchCode}` : `${NUMBER_PREFIX}${year}`;
}

async function branchCodeOf(deps: SupportWriteDeps): Promise<string | null> {
  const branchId = deps.requester.branchId;
  if (!branchId) {
    return null;
  }
  try {
    return (await readBranch({ db: deps.db, auth: deps.auth, resolver: deps.resolver }, branchId))
      .code;
  } catch (error) {
    if (error instanceof ScopedRecordNotFoundError) {
      return null;
    }
    throw error;
  }
}

function raiseSchema(catalogue: PermissionCatalogue) {
  const known = moduleLabels(catalogue);
  return createTicketSchema.superRefine((input, context) => {
    if (input.module !== '' && !known.has(input.module)) {
      context.addIssue({ code: 'custom', path: ['module'], message: 'Choose a module.' });
    }
  });
}

type RaiseInput = z.infer<ReturnType<typeof raiseSchema>>;

function raiseCommand(
  deps: SupportWriteDeps,
  branchCode: string | null,
): WriteCommand<RaiseInput, TicketRecord> {
  return {
    module: MODULE,
    entity: ENTITY,
    permission: { kind: 'catalogue', key: permissionKey(ticketsSave) },
    schema: raiseSchema(deps.catalogue),
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    branchId: (record) => record.branchId,
    write: async ({ tx, auth, input, stamp }) => {
      const id = uuidv7();
      const series = seriesOf(stamp.at, branchCode);
      const sequence = await nextTicketValue(tx, series, stamp, uuidv7());
      const row = await insertTicket(tx, {
        id,
        number: `${series}/${sequence}`,
        employeeCode: deps.requester.code,
        employeeName: deps.requester.name,
        branchId: deps.requester.branchId,
        module: input.module,
        category: input.category,
        description: input.description,
        priority: input.priority,
        screen: deps.context?.screen ?? null,
        recordRef: deps.context?.recordRef ?? null,
        requestId: deps.context?.requestId ?? null,
        stamp,
      });
      const first = await insertHistory(tx, {
        id: uuidv7(),
        ticketId: id,
        status: 'open',
        note: null,
        byName: deps.requester.name,
        stamp,
      });
      let attachments: AttachmentView[];
      try {
        attachments = await attachToRecord(tx, {
          auth,
          attachmentIds: input.attachmentIds,
          record: ref(id),
          now: stamp.at,
        });
      } catch (error) {
        // The files package names its own field. The request calls it `attachmentIds`.
        if (error instanceof WriteError && error.code === WriteErrorCode.invalid) {
          throw invalidField(
            'attachmentIds',
            error.fields?.[0]?.message ??
              'Each attachment must be one you uploaded, finished uploading, and not yet used.',
          );
        }
        throw error;
      }
      return { ...row, history: [first], attachments };
    },
    auditedRows: (_session, record) => [
      {
        entity: ENTITY,
        entityId: record.id,
        action: 'insert',
        branchId: record.branchId,
        fields: [
          { field: 'number', after: record.number },
          { field: 'module', after: record.module },
          { field: 'category', after: record.category },
          { field: 'priority', after: record.priority },
          { field: 'status', after: record.status },
          { field: 'attachment_count', after: record.attachments.length },
        ],
      },
    ],
    toData: (record) => toData(record, moduleLabels(deps.catalogue)),
  };
}

/** `POST /support/tickets`. Raises a ticket with a system number and attaches the uploads in one write. */
export async function raiseTicket(
  deps: SupportWriteDeps,
  body: unknown,
): Promise<{ data: TicketData }> {
  const caller = await writeCaller(deps);
  const result = await executeWrite(caller, raiseCommand(deps, await branchCodeOf(deps)), body);
  return { data: ticketSchema.parse(result.data) };
}

const statusSchema = changeTicketStatusSchema.extend({ id: z.string().uuid() });
type StatusInput = z.infer<typeof statusSchema>;

function statusCommand(deps: SupportWriteDeps): WriteCommand<StatusInput, TicketRecord> {
  return {
    module: MODULE,
    entity: ENTITY,
    permission: { kind: 'catalogue', key: permissionKey(deskEdit) },
    schema: statusSchema,
    expectedVersion: (input) => input.version,
    load: (tx, input) => loadRecord(tx, input.id),
    branchId: (record) => record.branchId,
    write: async ({ tx, existing, input, stamp }) => {
      if (!existing) {
        throw notFound();
      }
      if (existing.status === input.status) {
        throw invalidField('status', `The ticket is already ${input.status}.`);
      }
      const updated = await updateTicketStatus(tx, {
        id: existing.id,
        expectedVersion: input.version,
        status: input.status,
        stamp,
      });
      if (!updated) {
        return 'conflict';
      }
      const entry = await insertHistory(tx, {
        id: uuidv7(),
        ticketId: existing.id,
        status: input.status,
        note: input.note?.length ? input.note : null,
        byName: deps.requester.name,
        stamp,
      });
      return {
        ...updated,
        history: [...existing.history, entry],
        attachments: existing.attachments,
      };
    },
    auditedRows: ({ existing }, record) => [
      {
        entity: ENTITY,
        entityId: record.id,
        action: 'update',
        branchId: record.branchId,
        fields: [
          { field: 'status', before: existing?.status ?? null, after: record.status },
          ...(record.history.at(-1)?.note
            ? [{ field: 'note', after: record.history.at(-1)?.note ?? null }]
            : []),
        ],
      },
    ],
    toData: (record) => toData(record, moduleLabels(deps.catalogue)),
  };
}

/**
 * `POST /support/tickets/:id/status`. A stale `version` is WRITE-003 with the ticket as it now is in
 * `conflict.server`. An empty note is allowed and stored as no note. Setting the status the ticket
 * already has is WRITE-001 on `status`.
 */
export async function changeTicketStatus(
  deps: SupportWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: TicketData }> {
  if (!UUID.test(id)) {
    throw notFound();
  }
  const caller = await writeCaller(deps);
  const record = typeof body === 'object' && body !== null ? body : {};
  const result = await executeWrite(caller, statusCommand(deps), { ...record, id });
  return { data: ticketSchema.parse(result.data) };
}

/** `GET /support/tickets`. `scope=all` needs `support.desk.view`. */
export async function listTickets(caller: SupportCaller, query: unknown): Promise<TicketListData> {
  const parsed = ticketListQuerySchema.safeParse(query ?? {});
  if (!parsed.success) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: fieldsFromIssues(parsed.error.issues),
    });
  }
  const { scope, status, page, pageSize } = parsed.data;
  if (scope === 'all' && !canSeeAll(caller.permissions)) {
    throw missing(permissionKey(deskView));
  }
  const labels = moduleLabels(caller.catalogue);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const found = await listTicketRows(tx, {
      ...(scope === 'mine' ? { raisedBy: caller.auth.userId } : {}),
      ...(status ? { status } : {}),
      page,
      pageSize,
    });
    const histories = await listHistory(
      tx,
      found.rows.map((row) => row.id),
    );
    const rows: TicketData[] = [];
    for (const row of found.rows) {
      rows.push(
        toData(
          {
            ...row,
            history: histories.filter((entry) => entry.ticketId === row.id),
            attachments: await listRecordAttachments(tx, ref(row.id)),
          },
          labels,
        ),
      );
    }
    return ticketListSchema.parse({ rows, total: found.total });
  });
}

/** `GET /support/tickets/:id`. Your own ticket, or any with `support.desk.view`; otherwise WRITE-002. */
export async function readTicket(caller: SupportCaller, id: string): Promise<TicketData> {
  if (!UUID.test(id)) {
    throw notFound();
  }
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const record = await loadRecord(tx, id);
    if (!record || !mayRead(caller, record)) {
      throw notFound();
    }
    return toData(record, moduleLabels(caller.catalogue));
  });
}

/**
 * The file behind one attachment of a ticket the caller may read: the raiser (with
 * `support.tickets.view`) or a holder of `support.desk.view`. A ticket the caller may not read, an
 * attachment of another ticket and an unknown id are all WRITE-002.
 */
export async function openTicketAttachment(
  caller: SupportCaller,
  ticketId: string,
  attachmentId: string,
): Promise<AttachmentFile> {
  if (!caller.permissions.has(permissionKey(ticketsView)) && !canSeeAll(caller.permissions)) {
    throw missing(permissionKey(ticketsView));
  }
  if (!UUID.test(ticketId)) {
    throw notFound();
  }
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const row = await findTicket(tx, ticketId);
    if (!row || !mayRead(caller, row)) {
      throw notFound();
    }
    const file = await openRecordAttachment(tx, ref(ticketId), attachmentId);
    if (!file) {
      throw notFound();
    }
    return file;
  });
}
