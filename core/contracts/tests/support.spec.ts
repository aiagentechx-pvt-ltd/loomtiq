import {
  changeTicketStatusSchema,
  createTicketSchema,
  ticketListQuerySchema,
  ticketListSchema,
  ticketSchema,
} from '../src';

const valid = {
  module: 'workforce',
  category: 'application-issue',
  priority: 'medium',
  description: 'The employee list does not load.',
  attachmentIds: [],
};

function fieldsOf(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => String(issue.path[0]));
}

describe('createTicketSchema', () => {
  it('accepts the shape of section 4.10 and trims the description', () => {
    const parsed = createTicketSchema.parse({ ...valid, description: '  Describe it fully.  ' });
    expect(parsed.description).toBe('Describe it fully.');
    expect(parsed.attachmentIds).toEqual([]);
  });

  it('treats a missing attachmentIds as none', () => {
    const { attachmentIds: _omitted, ...rest } = valid;
    expect(createTicketSchema.parse(rest).attachmentIds).toEqual([]);
  });

  it.each([
    ['a short description', { description: 'too short' }, 'description'],
    ['a long description', { description: 'x'.repeat(4001) }, 'description'],
    ['a category outside the list', { category: 'rumour' }, 'category'],
    ['a priority outside the list', { priority: 'urgent' }, 'priority'],
    ['a blank module', { module: '  ' }, 'module'],
    ['six attachments', { attachmentIds: ['a', 'b', 'c', 'd', 'e', 'f'] }, 'attachmentIds'],
  ])('refuses %s on the field', (_name, change, field) => {
    expect(fieldsOf(createTicketSchema.safeParse({ ...valid, ...change }))).toEqual([field]);
  });
});

describe('ticketListQuerySchema', () => {
  it('defaults to my tickets, page 1, 25 a page', () => {
    expect(ticketListQuerySchema.parse({})).toEqual({ scope: 'mine', page: 1, pageSize: 25 });
  });

  it('reads the query strings the screen sends', () => {
    expect(
      ticketListQuerySchema.parse({ scope: 'all', status: 'closed', page: '2', pageSize: '50' }),
    ).toEqual({ scope: 'all', status: 'closed', page: 2, pageSize: 50 });
  });

  it('treats a blank status as no filter', () => {
    expect(ticketListQuerySchema.parse({ status: '' }).status).toBeUndefined();
  });

  it.each([
    [{ scope: 'everyone' }, 'scope'],
    [{ status: 'lost' }, 'status'],
    [{ page: '0' }, 'page'],
    [{ pageSize: '10' }, 'pageSize'],
  ])('refuses %j on the field', (query, field) => {
    expect(fieldsOf(ticketListQuerySchema.safeParse(query))).toEqual([field]);
  });
});

describe('changeTicketStatusSchema', () => {
  it('allows an empty, a missing and a null note', () => {
    expect(changeTicketStatusSchema.parse({ status: 'closed', note: '', version: 1 }).note).toBe(
      '',
    );
    expect(changeTicketStatusSchema.parse({ status: 'closed', version: 1 }).note).toBeUndefined();
    expect(
      changeTicketStatusSchema.parse({ status: 'closed', note: null, version: 1 }).note,
    ).toBeNull();
  });

  it('refuses a long note, an unknown status and no version', () => {
    expect(
      fieldsOf(
        changeTicketStatusSchema.safeParse({
          status: 'closed',
          note: 'n'.repeat(1001),
          version: 1,
        }),
      ),
    ).toEqual(['note']);
    expect(fieldsOf(changeTicketStatusSchema.safeParse({ status: 'lost', version: 1 }))).toEqual([
      'status',
    ]);
    expect(fieldsOf(changeTicketStatusSchema.safeParse({ status: 'closed' }))).toEqual(['version']);
  });
});

describe('ticketSchema', () => {
  const ticket = {
    id: '0197c9a2-0000-7000-8000-000000000001',
    number: 'TKT26/1001/42',
    employee: { code: 'E-1', name: 'Priya Nair' },
    branchId: null,
    module: 'workforce',
    moduleLabel: 'Workforce',
    category: 'other',
    description: 'A description long enough.',
    priority: 'low',
    status: 'open',
    context: { screen: null, recordRef: null, requestId: null },
    attachments: [],
    history: [{ at: '2026-11-22T10:00:00.000Z', status: 'open', note: null, by: 'Priya Nair' }],
    createdAt: '2026-11-22T10:00:00.000Z',
    updatedAt: '2026-11-22T10:00:00.000Z',
    version: 1,
  };

  it('describes a ticket with its module label, and a page of them', () => {
    expect(ticketSchema.parse(ticket)).toEqual(ticket);
    expect(ticketListSchema.parse({ rows: [ticket], total: 1 }).rows).toHaveLength(1);
  });

  it('needs the module label', () => {
    const { moduleLabel: _label, ...without } = ticket;
    expect(ticketSchema.safeParse(without).success).toBe(false);
  });
});
