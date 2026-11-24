import { z } from 'zod';

/** The categories a support ticket can have. */
export const TICKET_CATEGORIES = [
  'application-issue',
  'transaction-error',
  'access',
  'how-to',
  'other',
] as const;
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const TICKET_STATUSES = ['open', 'in-progress', 'resolved', 'closed'] as const;

export const TICKET_DESCRIPTION_MIN = 10;
export const TICKET_DESCRIPTION_MAX = 4000;
export const TICKET_MAX_ATTACHMENTS = 5;
export const TICKET_NOTE_MAX = 1000;
export const ticketPageSizes = [25, 50, 100] as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];

function blankToUndefined(value: unknown): unknown {
  return value === undefined || value === '' ? undefined : value;
}

/**
 * `POST /support/tickets`. The screen, record and request reference are not sent: the server
 * captures them. A bad `attachmentIds` entry is WRITE-001 on `attachmentIds`.
 */
export const createTicketSchema = z.object({
  module: z.string().trim().min(1, 'Choose a module.').max(100, 'The module is not valid.'),
  category: z.enum(TICKET_CATEGORIES, { message: 'Choose a category.' }),
  priority: z.enum(TICKET_PRIORITIES, { message: 'Choose a priority.' }),
  description: z
    .string()
    .trim()
    .min(
      TICKET_DESCRIPTION_MIN,
      `Describe the problem in at least ${TICKET_DESCRIPTION_MIN} characters.`,
    )
    .max(
      TICKET_DESCRIPTION_MAX,
      `Describe the problem in at most ${TICKET_DESCRIPTION_MAX} characters.`,
    ),
  attachmentIds: z
    // An entry that is not a string becomes '', which is not an id, so the files package refuses it
    // on `attachmentIds` like any other bad id.
    .array(z.string().catch(''))
    .max(TICKET_MAX_ATTACHMENTS, `Attach at most ${TICKET_MAX_ATTACHMENTS} files.`)
    .default([]),
});

export type CreateTicketInput = z.infer<typeof createTicketSchema>;

/** `GET /support/tickets`. `all` needs `support.desk.view`. */
export const ticketListQuerySchema = z.object({
  scope: z.preprocess(blankToUndefined, z.enum(['mine', 'all']).default('mine')),
  status: z.preprocess(blankToUndefined, z.enum(TICKET_STATUSES).optional()),
  page: z.preprocess(
    blankToUndefined,
    z.coerce.number().int().positive('Page must be at least 1.').default(1),
  ),
  pageSize: z.preprocess(
    blankToUndefined,
    z.coerce
      .number()
      .int()
      .refine(
        (value): value is 25 | 50 | 100 => (ticketPageSizes as readonly number[]).includes(value),
        'Page size must be 25, 50, or 100.',
      )
      .default(25),
  ),
});

export type TicketListQuery = z.infer<typeof ticketListQuerySchema>;

/** `POST /support/tickets/:id/status`. An empty note is allowed and stored as no note. */
export const changeTicketStatusSchema = z.object({
  status: z.enum(TICKET_STATUSES, { message: 'Choose a status.' }),
  note: z
    .string()
    .trim()
    .max(TICKET_NOTE_MAX, `The note must be at most ${TICKET_NOTE_MAX} characters.`)
    .nullish(),
  version: z.number().int().positive(),
});

export type ChangeTicketStatusInput = z.infer<typeof changeTicketStatusSchema>;

export const ticketSchema = z.object({
  id: z.string().uuid(),
  /** System number, such as `TKT26/1001/42`. */
  number: z.string(),
  employee: z.object({ code: z.string(), name: z.string() }),
  branchId: z.string().uuid().nullable(),
  /** A module id from `/auth/menu`. */
  module: z.string(),
  /** The module's name as `/access/permissions` labels it, so a desk agent without that menu can still triage. */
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
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      size: z.number().int(),
      contentType: z.string(),
    }),
  ),
  history: z.array(
    z.object({
      /** ISO 8601 UTC. */
      at: z.string(),
      status: z.string(),
      note: z.string().nullable(),
      by: z.string(),
    }),
  ),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
});

export type TicketData = z.infer<typeof ticketSchema>;

export const ticketListSchema = z.object({
  rows: z.array(ticketSchema),
  total: z.number().int().nonnegative(),
});

export type TicketListData = z.infer<typeof ticketListSchema>;
