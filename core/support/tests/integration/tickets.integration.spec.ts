import { AuthError } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { ticketSchema, type TicketData } from '@loomtiq/contracts';
import {
  changeTicketStatus,
  listTickets,
  openTicketAttachment,
  raiseTicket,
  readTicket,
} from '../../application';
import { auditedFields, countRows, recordOfAttachment } from './admin.sql-escape';
import {
  branchOf,
  database,
  deskKeys,
  failureOf,
  home,
  keys,
  people,
  raise,
  reader,
  seedOrg,
  staffKeys,
  upload,
  writer,
} from './support';

async function expectWrite(promise: Promise<unknown>, code: string, field?: string) {
  const error = await failureOf(promise);
  expect(error).toBeInstanceOf(WriteError);
  const failure = error as WriteError;
  expect(failure.code).toBe(code);
  if (field) {
    expect(failure.fields?.map((entry) => entry.field)).toEqual([field]);
  }
  return failure;
}

describe('raising a ticket', () => {
  beforeEach(seedOrg);

  it('stores the ticket with a system number, the raiser, the module label and its first history row', async () => {
    const { raiser } = people();
    const ticket = await raise(raiser, { module: 'workforce' });
    expect(ticketSchema.parse(ticket)).toEqual(ticket);
    const branchCode = home().branches.find((item) => item.id === branchOf(raiser))?.code;
    expect(ticket.number).toBe(`TKT${String(new Date().getUTCFullYear() % 100)}/${branchCode}/1`);
    expect(ticket.employee).toEqual({ code: `E-${raiser.email}`, name: raiser.name });
    expect(ticket.branchId).toBe(branchOf(raiser));
    expect(ticket.module).toBe('workforce');
    expect(ticket.moduleLabel).toBe('Workforce');
    expect(ticket.status).toBe('open');
    expect(ticket.version).toBe(1);
    expect(ticket.attachments).toEqual([]);
    expect(ticket.history).toEqual([
      { at: ticket.createdAt, status: 'open', note: null, by: raiser.name },
    ]);
    expect(ticket.context).toEqual({ screen: null, recordRef: null, requestId: null });
  });

  it('captures the screen and the request reference the host passes', async () => {
    const { raiser } = people();
    const ticket = await raise(raiser, {}, staffKeys, {
      screen: '/workforce/employees/104382',
      recordRef: null,
      requestId: 'req-7',
    });
    expect(ticket.context).toEqual({
      screen: '/workforce/employees/104382',
      recordRef: null,
      requestId: 'req-7',
    });
  });

  it('numbers tickets one after another in a series, even when they are raised together', async () => {
    const { raiser } = people();
    const raised = await Promise.all([1, 2, 3, 4, 5].map(() => raise(raiser)));
    const sequence = raised.map((item) => Number(item.number.split('/').at(-1))).sort();
    expect(sequence).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(raised.map((item) => item.number)).size).toBe(5);
  });

  it('writes an audit row for the new ticket', async () => {
    const { raiser } = people();
    const ticket = await raise(raiser);
    expect(await auditedFields(database.adminUrl, ticket.id)).toEqual(
      expect.arrayContaining([
        'number',
        'module',
        'category',
        'priority',
        'status',
        'write_outcome',
      ]),
    );
  });

  describe('refusals', () => {
    it('refuses a caller without support.tickets.save', async () => {
      const { raiser } = people();
      const error = await failureOf(raise(raiser, {}, [keys.view]));
      expect(error).toBeInstanceOf(AuthError);
      expect(await countRows(database.adminUrl, 'ticket')).toBe(0);
    });

    it.each([
      ['a description under 10 characters', { description: 'too short' }, 'description'],
      ['a description over 4000 characters', { description: 'x'.repeat(4001) }, 'description'],
      ['a blank description', { description: '          ' }, 'description'],
      ['an unknown category', { category: 'rumour' }, 'category'],
      ['an unknown priority', { priority: 'urgent' }, 'priority'],
      ['no module', { module: '' }, 'module'],
      ['a module the catalogue does not have', { module: 'zoo' }, 'module'],
    ])('refuses %s with WRITE-001 on the field', async (_name, overrides, field) => {
      const { raiser } = people();
      await expectWrite(raise(raiser, overrides), WriteErrorCode.invalid, field);
      expect(await countRows(database.adminUrl, 'ticket')).toBe(0);
    });

    it('accepts a description of exactly 10 and exactly 4000 characters', async () => {
      const { raiser } = people();
      expect((await raise(raiser, { description: 'x'.repeat(10) })).description).toHaveLength(10);
      expect((await raise(raiser, { description: 'y'.repeat(4000) })).description).toHaveLength(
        4000,
      );
    });

    it('refuses a body that is not an object', async () => {
      const { raiser } = people();
      await expectWrite(raiseTicket(writer(raiser), 'nonsense'), WriteErrorCode.invalid);
    });
  });

  describe('attachments', () => {
    it('attaches the caller own available files and lists them on the ticket', async () => {
      const { raiser } = people();
      const first = await upload(raiser, { name: 'a.txt' });
      const second = await upload(raiser, { name: 'b.txt' });
      const ticket = await raise(raiser, { attachmentIds: [first, second] });
      expect(ticket.attachments.map((item) => [item.id, item.name, item.contentType])).toEqual([
        [first, 'a.txt', 'text/plain'],
        [second, 'b.txt', 'text/plain'],
      ]);
      expect(ticket.attachments[0]?.size).toBe(12);
      expect(await recordOfAttachment(database.adminUrl, first)).toEqual({
        record_module: 'support',
        record_entity: 'ticket',
        record_id: ticket.id,
      });
    });

    it('allows five files and refuses a sixth with WRITE-001 on attachmentIds', async () => {
      const { raiser } = people();
      const ids: string[] = [];
      for (let index = 0; index < 5; index += 1) {
        ids.push(await upload(raiser, { name: `f${String(index)}.txt` }));
      }
      const sixth = await upload(raiser);
      await expectWrite(
        raise(raiser, { attachmentIds: [...ids, sixth] }),
        WriteErrorCode.invalid,
        'attachmentIds',
      );
      expect(await countRows(database.adminUrl, 'ticket')).toBe(0);
      expect((await raise(raiser, { attachmentIds: ids })).attachments).toHaveLength(5);
    });

    it("refuses someone else's file, and creates no ticket", async () => {
      const { raiser, colleague } = people();
      const theirs = await upload(colleague);
      await expectWrite(
        raise(raiser, { attachmentIds: [theirs] }),
        WriteErrorCode.invalid,
        'attachmentIds',
      );
      expect(await countRows(database.adminUrl, 'ticket')).toBe(0);
      expect(await recordOfAttachment(database.adminUrl, theirs)).toEqual({
        record_module: null,
        record_entity: null,
        record_id: null,
      });
    });

    it('refuses a file that has not finished uploading', async () => {
      const { raiser } = people();
      const pending = await upload(raiser, { finish: false });
      await expectWrite(
        raise(raiser, { attachmentIds: [pending] }),
        WriteErrorCode.invalid,
        'attachmentIds',
      );
    });

    it('refuses a file that already belongs to a ticket', async () => {
      const { raiser } = people();
      const file = await upload(raiser);
      await raise(raiser, { attachmentIds: [file] });
      await expectWrite(
        raise(raiser, { attachmentIds: [file] }),
        WriteErrorCode.invalid,
        'attachmentIds',
      );
      expect(await countRows(database.adminUrl, 'ticket')).toBe(1);
    });

    it('refuses an unknown id, one that is not an id, and the same id twice', async () => {
      const { raiser } = people();
      const file = await upload(raiser);
      for (const attachmentIds of [[uuidv7()], ['not-an-id'], [file, file]]) {
        await expectWrite(
          raise(raiser, { attachmentIds }),
          WriteErrorCode.invalid,
          'attachmentIds',
        );
      }
      expect(await countRows(database.adminUrl, 'ticket')).toBe(0);
    });
  });
});

describe('listing tickets', () => {
  beforeEach(seedOrg);

  it('shows scope mine to the raiser only, and scope all to the desk', async () => {
    const { raiser, colleague, agent } = people();
    const mine = await raise(raiser);
    const theirs = await raise(colleague);
    const own = await listTickets(reader(raiser), { scope: 'mine' });
    expect(own.rows.map((row) => row.id)).toEqual([mine.id]);
    expect(own.total).toBe(1);
    const all = await listTickets(reader(agent, deskKeys), { scope: 'all' });
    expect(all.rows.map((row) => row.id).sort()).toEqual([mine.id, theirs.id].sort());
    expect(all.total).toBe(2);
    // A desk agent's own list is still only their own.
    expect((await listTickets(reader(agent, deskKeys), { scope: 'mine' })).total).toBe(0);
  });

  it('defaults to scope mine', async () => {
    const { raiser, colleague } = people();
    await raise(raiser);
    await raise(colleague);
    expect((await listTickets(reader(raiser), {})).total).toBe(1);
  });

  it('refuses scope all without support.desk.view, with AUTH-005', async () => {
    const { raiser } = people();
    const error = await failureOf(listTickets(reader(raiser), { scope: 'all' }));
    expect(error).toBeInstanceOf(AuthError);
  });

  it('filters by status', async () => {
    const { raiser, agent } = people();
    const first = await raise(raiser);
    await raise(raiser);
    await changeTicketStatus(writer(agent, deskKeys), first.id, {
      status: 'resolved',
      note: '',
      version: first.version,
    });
    const resolved = await listTickets(reader(raiser), { scope: 'mine', status: 'resolved' });
    expect(resolved.rows.map((row) => row.id)).toEqual([first.id]);
    expect(resolved.total).toBe(1);
    expect((await listTickets(reader(raiser), { scope: 'mine', status: 'open' })).total).toBe(1);
  });

  it('pages newest first and reports the total', async () => {
    const { raiser } = people();
    const raised: TicketData[] = [];
    for (let index = 0; index < 27; index += 1) {
      raised.push(await raise(raiser));
    }
    const firstPage = await listTickets(reader(raiser), { scope: 'mine', page: 1, pageSize: 25 });
    const secondPage = await listTickets(reader(raiser), { scope: 'mine', page: 2, pageSize: 25 });
    expect(firstPage.total).toBe(27);
    expect(secondPage.total).toBe(27);
    expect(firstPage.rows).toHaveLength(25);
    expect(secondPage.rows).toHaveLength(2);
    const newestFirst = [...raised].reverse().map((item) => item.id);
    expect([...firstPage.rows, ...secondPage.rows].map((row) => row.id)).toEqual(newestFirst);
    expect((await listTickets(reader(raiser), { scope: 'mine', page: 3 })).rows).toEqual([]);
  });

  it('carries attachments, history and the module label on each row', async () => {
    const { raiser } = people();
    const file = await upload(raiser);
    await raise(raiser, { attachmentIds: [file] });
    const [row] = (await listTickets(reader(raiser), { scope: 'mine' })).rows;
    expect(row?.attachments.map((item) => item.id)).toEqual([file]);
    expect(row?.history).toHaveLength(1);
    expect(row?.moduleLabel).toBe('Workforce');
  });

  it.each([
    ['a page below 1', { page: '0' }, 'page'],
    ['a page size that is not 25, 50 or 100', { pageSize: '10' }, 'pageSize'],
    ['an unknown scope', { scope: 'everyone' }, 'scope'],
    ['an unknown status', { status: 'lost' }, 'status'],
  ])('refuses %s with WRITE-001', async (_name, query, field) => {
    const { raiser } = people();
    await expectWrite(listTickets(reader(raiser), query), WriteErrorCode.invalid, field);
  });

  it('does not show the other tenant', async () => {
    const { raiser, stranger } = people();
    await raise(raiser);
    const theirs = await listTickets(reader(stranger, deskKeys), { scope: 'all' });
    expect(theirs).toEqual({ rows: [], total: 0 });
  });
});

describe('reading a ticket', () => {
  beforeEach(seedOrg);

  it('lets the raiser and the desk read it, and tells anyone else it is not there', async () => {
    const { raiser, colleague, agent, stranger } = people();
    const ticket = await raise(raiser);
    expect((await readTicket(reader(raiser), ticket.id)).id).toBe(ticket.id);
    expect((await readTicket(reader(agent, deskKeys), ticket.id)).id).toBe(ticket.id);
    await expectWrite(readTicket(reader(colleague), ticket.id), WriteErrorCode.notFound);
    await expectWrite(readTicket(reader(stranger, deskKeys), ticket.id), WriteErrorCode.notFound);
    await expectWrite(readTicket(reader(raiser), uuidv7()), WriteErrorCode.notFound);
    await expectWrite(readTicket(reader(raiser), 'nope'), WriteErrorCode.notFound);
  });
});

describe('changing the status', () => {
  beforeEach(seedOrg);

  it('records the status, the note and who changed it, and moves the version', async () => {
    const { raiser, agent } = people();
    const ticket = await raise(raiser);
    const changed = (
      await changeTicketStatus(writer(agent, deskKeys), ticket.id, {
        status: 'in-progress',
        note: '  Looking into it  ',
        version: 1,
      })
    ).data;
    expect(changed.status).toBe('in-progress');
    expect(changed.version).toBe(2);
    expect(changed.history.map((entry) => [entry.status, entry.note, entry.by])).toEqual([
      ['open', null, raiser.name],
      ['in-progress', 'Looking into it', agent.name],
    ]);
    expect((await readTicket(reader(raiser), ticket.id)).status).toBe('in-progress');
    expect(await auditedFields(database.adminUrl, ticket.id)).toEqual(
      expect.arrayContaining(['status', 'note']),
    );
  });

  it('accepts an empty note, or none, and stores no note', async () => {
    const { raiser, agent } = people();
    const ticket = await raise(raiser);
    const changed = (
      await changeTicketStatus(writer(agent, deskKeys), ticket.id, {
        status: 'resolved',
        note: '',
        version: 1,
      })
    ).data;
    expect(changed.history.at(-1)?.note).toBeNull();
    const omitted = (
      await changeTicketStatus(writer(agent, deskKeys), ticket.id, {
        status: 'closed',
        version: 2,
      })
    ).data;
    expect(omitted.history.at(-1)).toMatchObject({ status: 'closed', note: null });
  });

  it('refuses a caller without support.desk.edit', async () => {
    const { raiser } = people();
    const ticket = await raise(raiser);
    const error = await failureOf(
      changeTicketStatus(writer(raiser), ticket.id, { status: 'closed', note: '', version: 1 }),
    );
    expect(error).toBeInstanceOf(AuthError);
  });

  it.each([
    ['an unknown status', { status: 'lost', note: '', version: 1 }, 'status'],
    [
      'a note over 1000 characters',
      { status: 'closed', note: 'n'.repeat(1001), version: 1 },
      'note',
    ],
    ['no version', { status: 'closed', note: '' }, 'version'],
    ['the status the ticket already has', { status: 'open', note: '', version: 1 }, 'status'],
  ])('refuses %s with WRITE-001', async (_name, body, field) => {
    const { raiser, agent } = people();
    const ticket = await raise(raiser);
    await expectWrite(
      changeTicketStatus(writer(agent, deskKeys), ticket.id, body),
      WriteErrorCode.invalid,
      field,
    );
  });

  it('answers WRITE-002 for a ticket that is not there', async () => {
    const { agent } = people();
    await expectWrite(
      changeTicketStatus(writer(agent, deskKeys), uuidv7(), {
        status: 'closed',
        note: '',
        version: 1,
      }),
      WriteErrorCode.notFound,
    );
    await expectWrite(
      changeTicketStatus(writer(agent, deskKeys), 'nope', { status: 'closed', version: 1 }),
      WriteErrorCode.notFound,
    );
  });

  it('answers WRITE-003 for a stale version, with the ticket as it now is in conflict.server', async () => {
    const { raiser, agent } = people();
    const ticket = await raise(raiser);
    await changeTicketStatus(writer(agent, deskKeys), ticket.id, {
      status: 'in-progress',
      note: 'first',
      version: 1,
    });
    const failure = await expectWrite(
      changeTicketStatus(writer(agent, deskKeys), ticket.id, {
        status: 'resolved',
        note: 'second',
        version: 1,
      }),
      WriteErrorCode.conflict,
    );
    expect(failure.conflict?.version).toBe(2);
    expect(failure.conflict?.changedBy.displayName).toBe(agent.email);
    const server = ticketSchema.parse(failure.conflict?.server);
    expect(server.status).toBe('in-progress');
    expect(server.version).toBe(2);
    expect(server.history.map((entry) => entry.note)).toEqual([null, 'first']);
    // Nothing was written by the refused change.
    expect((await readTicket(reader(raiser), ticket.id)).version).toBe(2);
  });

  it('does not touch a ticket of another tenant', async () => {
    const { raiser, stranger } = people();
    const ticket = await raise(raiser);
    await expectWrite(
      changeTicketStatus(writer(stranger, deskKeys), ticket.id, {
        status: 'closed',
        note: '',
        version: 1,
      }),
      WriteErrorCode.notFound,
    );
  });
});

describe('opening an attachment', () => {
  beforeEach(seedOrg);

  async function ticketWithFile() {
    const { raiser } = people();
    const file = await upload(raiser, { name: 'trace.txt' });
    const ticket = await raise(raiser, { attachmentIds: [file] });
    return { file, ticket };
  }

  it('gives the raiser and a desk viewer the file', async () => {
    const { raiser, agent } = people();
    const { file, ticket } = await ticketWithFile();
    const own = await openTicketAttachment(reader(raiser), ticket.id, file);
    expect(own).toMatchObject({ name: 'trace.txt', contentType: 'text/plain', size: 12 });
    const desk = await openTicketAttachment(reader(agent, [keys.deskView]), ticket.id, file);
    expect(desk.name).toBe('trace.txt');
  });

  it('refuses another user of the tenant, and another tenant, as not found', async () => {
    const { colleague, stranger } = people();
    const { file, ticket } = await ticketWithFile();
    await expectWrite(
      openTicketAttachment(reader(colleague), ticket.id, file),
      WriteErrorCode.notFound,
    );
    await expectWrite(
      openTicketAttachment(reader(stranger, deskKeys), ticket.id, file),
      WriteErrorCode.notFound,
    );
  });

  it('refuses a caller who holds neither support.tickets.view nor support.desk.view', async () => {
    const { raiser } = people();
    const { file, ticket } = await ticketWithFile();
    const error = await failureOf(
      openTicketAttachment(reader(raiser, [keys.save]), ticket.id, file),
    );
    expect(error).toBeInstanceOf(AuthError);
  });

  it('refuses an attachment that belongs to another ticket, or does not exist', async () => {
    const { raiser } = people();
    const { ticket } = await ticketWithFile();
    const otherFile = await upload(raiser);
    await raise(raiser, { attachmentIds: [otherFile] });
    await expectWrite(
      openTicketAttachment(reader(raiser), ticket.id, otherFile),
      WriteErrorCode.notFound,
    );
    await expectWrite(
      openTicketAttachment(reader(raiser), ticket.id, uuidv7()),
      WriteErrorCode.notFound,
    );
    await expectWrite(
      openTicketAttachment(reader(raiser), ticket.id, 'nope'),
      WriteErrorCode.notFound,
    );
  });

  it('does not open a file the raiser uploaded but never attached', async () => {
    const { raiser } = people();
    const { ticket } = await ticketWithFile();
    const loose = await upload(raiser);
    await expectWrite(
      openTicketAttachment(reader(raiser), ticket.id, loose),
      WriteErrorCode.notFound,
    );
  });
});
