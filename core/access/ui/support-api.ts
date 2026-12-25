import { z } from 'zod';
import { uploadFile, type UploadFileResult } from '@loomtiq/ui/form';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { AdminFailure, AdminResult } from './admin-api';
import { readResult } from './http-admin-api';

/**
 * The API's ticket and upload shapes, copied exactly. Replace with the schemas from
 * `@loomtiq/contracts` when they land there.
 */
export const TICKET_CATEGORIES = [
  'application-issue',
  'transaction-error',
  'access',
  'how-to',
  'other',
] as const;
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const TICKET_STATUSES = ['open', 'in-progress', 'resolved', 'closed'] as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export interface TicketAttachment {
  id: string;
  name: string;
  /** Bytes. */
  size: number;
  contentType: string;
}

export interface Ticket {
  id: string;
  /** System number, such as `TKT26/1001/42`. */
  number: string;
  employee: { code: string; name: string };
  branchId: string | null;
  /** A module id from `/auth/menu`. */
  module: string;
  /** The module's name in the permission catalogue, or its id when the catalogue no longer knows it. */
  moduleLabel: string;
  category: TicketCategory;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  context: { screen: string | null; recordRef: string | null; requestId: string | null };
  attachments: TicketAttachment[];
  history: { at: string; status: string; note: string | null; by: string }[];
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface TicketQuery {
  /** `all` needs `support.desk.view`. */
  scope: 'mine' | 'all';
  status?: TicketStatus;
  page: number;
  pageSize: 25 | 50 | 100;
}

export interface NewTicket {
  module: string;
  category: TicketCategory;
  description: string;
  priority: TicketPriority;
  attachmentIds: string[];
}

export interface StatusChange {
  status: TicketStatus;
  note: string;
  version: number;
}

export interface SupportApi {
  listTickets(query: TicketQuery): Promise<AdminResult<{ rows: Ticket[]; total: number }>>;
  /** Your own ticket, or any with `support.desk.view`. Anyone else's is `WRITE-002`. */
  getTicket(id: string): Promise<AdminResult<Ticket>>;
  /** `requestId` goes as `X-Request-Id`, so the desk can find the request that failed. */
  createTicket(body: NewTicket, options?: { requestId?: string }): Promise<AdminResult<Ticket>>;
  changeStatus(id: string, body: StatusChange): Promise<AdminResult<Ticket>>;
  /** Starts the upload, sends the bytes to the pre-signed URL, then completes it. */
  uploadAttachment(file: File): Promise<AdminResult<TicketAttachment>>;
}

function postJson(
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const headers = {
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    ...extraHeaders,
  };
  return fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: Object.keys(headers).length === 0 ? undefined : headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const uploadedAttachmentSchema = z.object({
  attachmentId: z.string(),
  name: z.string(),
  size: z.number(),
  contentType: z.string(),
});

const INVALID_REQUEST: AdminFailure = { code: 'WRITE-001', message: 'The request is not valid.' };

function uploadFailure(failed: Extract<UploadFileResult, { ok: false }>): AdminFailure {
  if (failed.step === 'bytes') {
    return { code: 'FILE-UPLOAD', message: 'The file was not stored.' };
  }
  const parsed = writeFailureSchema.safeParse(failed.body);
  if (!parsed.success) {
    return INVALID_REQUEST;
  }
  const { code, message, fields, conflict } = parsed.data;
  return { code, message, fields, conflict };
}

/**
 * Where a ticket's attachment downloads. A plain link works: the session cookie goes with it, and
 * the API answers with the file or a short-lived redirect to it. It names the version itself, because
 * the shell adds it to calls made with `fetch` only.
 */
export function ticketAttachmentHref(ticketId: string, attachmentId: string): string {
  return `/v1/support/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

/** Browser client for the support ticket and file upload routes. */
export function createHttpSupportApi(): SupportApi {
  return {
    async listTickets(query) {
      const params = new URLSearchParams({
        scope: query.scope,
        page: String(query.page),
        pageSize: String(query.pageSize),
      });
      if (query.status) {
        params.set('status', query.status);
      }
      return readResult(
        await fetch(`/support/tickets?${params.toString()}`, { credentials: 'same-origin' }),
      );
    },
    async getTicket(id) {
      return readResult(
        await fetch(`/support/tickets/${encodeURIComponent(id)}`, { credentials: 'same-origin' }),
      );
    },
    async createTicket(body, options) {
      return readResult(
        await postJson(
          '/support/tickets',
          body,
          options?.requestId ? { 'X-Request-Id': options.requestId } : {},
        ),
      );
    },
    async changeStatus(id, body) {
      return readResult(await postJson(`/support/tickets/${encodeURIComponent(id)}/status`, body));
    },
    async uploadAttachment(file) {
      const uploaded = await uploadFile(fetch, file);
      if (!uploaded.ok) {
        return { ok: false, failure: uploadFailure(uploaded) };
      }
      const attachment = uploadedAttachmentSchema.safeParse(uploaded.body);
      if (!attachment.success) {
        return { ok: false, failure: INVALID_REQUEST };
      }
      const { attachmentId, name, size, contentType } = attachment.data;
      return { ok: true, data: { id: attachmentId, name, size, contentType } };
    },
  };
}

const ticketSchema = z.object({
  id: z.string(),
  number: z.string(),
  employee: z.object({ code: z.string(), name: z.string() }),
  branchId: z.string().nullable(),
  module: z.string(),
  moduleLabel: z.string(),
  category: z.enum(TICKET_CATEGORIES),
  description: z.string(),
  priority: z.enum(TICKET_PRIORITIES),
  status: z.enum(TICKET_STATUSES),
  context: z.object({
    screen: z.string().nullable(),
    recordRef: z.string().nullable(),
    requestId: z.string().nullable(),
  }),
  attachments: z.array(
    z.object({ id: z.string(), name: z.string(), size: z.number(), contentType: z.string() }),
  ),
  history: z.array(
    z.object({ at: z.string(), status: z.string(), note: z.string().nullable(), by: z.string() }),
  ),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number(),
});

/** The ticket a conflict carries as it now is on the server, or null when it is not one. */
export function conflictTicket(server: unknown): Ticket | null {
  const parsed = ticketSchema.safeParse(server);
  return parsed.success ? parsed.data : null;
}
