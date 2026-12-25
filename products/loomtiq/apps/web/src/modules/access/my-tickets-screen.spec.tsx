import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  MyTicketsScreen,
  TicketDetailScreen,
  type SupportApi,
  type Ticket,
} from '@loomtiq/access/ui';

type ListResult = Awaited<ReturnType<SupportApi['listTickets']>>;
type OneResult = Awaited<ReturnType<SupportApi['getTicket']>>;

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 't1',
    number: 'TKT26/1001/42',
    employee: { code: 'E1001', name: 'Asha Rao' },
    branchId: null,
    module: 'workforce',
    moduleLabel: 'Workforce',
    category: 'transaction-error',
    description: 'The leave form fails on save.',
    priority: 'high',
    status: 'open',
    context: { screen: '/workforce/leave', recordRef: null, requestId: null },
    attachments: [],
    history: [{ at: '2026-11-21T09:14:00.000Z', status: 'open', note: null, by: 'Asha Rao' }],
    createdAt: '2026-11-21T09:14:00.000Z',
    // 01:30 on 22 Nov in Kolkata, still 21 Nov in UTC.
    updatedAt: '2026-11-21T20:00:00.000Z',
    version: 1,
    ...overrides,
  };
}

const openTicket = ticket();
const workedOn = ticket({
  id: 't2',
  number: 'TKT26/1001/41',
  module: 'master-data',
  moduleLabel: 'Master data',
  category: 'access',
  description: 'I cannot open the branch list.',
  status: 'in-progress',
});
const closedTicket = ticket({
  id: 't3',
  number: 'TKT26/1001/40',
  description: 'How do I print a payslip?',
  category: 'how-to',
  status: 'closed',
});

const page = (rows: Ticket[], total = rows.length): ListResult => ({
  ok: true,
  data: { rows, total },
});

function makeApi(overrides: Partial<SupportApi> = {}): SupportApi {
  return {
    listTickets: vi
      .fn<SupportApi['listTickets']>()
      .mockImplementation((query) =>
        Promise.resolve(
          query.status === 'open' ? page([openTicket]) : page([openTicket, workedOn, closedTicket]),
        ),
      ),
    getTicket: vi.fn<SupportApi['getTicket']>().mockResolvedValue({ ok: true, data: openTicket }),
    createTicket: vi.fn<SupportApi['createTicket']>(),
    changeStatus: vi.fn<SupportApi['changeStatus']>(),
    uploadAttachment: vi.fn<SupportApi['uploadAttachment']>(),
    ...overrides,
  };
}

function renderList(api: SupportApi, onOpen = vi.fn()) {
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <MyTicketsScreen api={api} ticketHref={(id) => `/helpdesk/tickets/${id}`} onOpen={onOpen} />
    </UiKitProvider>,
  );
  return onOpen;
}

function renderDetail(api: SupportApi, onBack = vi.fn()) {
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <TicketDetailScreen api={api} ticketId="t1" listHref="/helpdesk/tickets" onBack={onBack} />
    </UiKitProvider>,
  );
  return onBack;
}

const table = () => screen.findByRole('table', { name: 'My tickets' });
const numbers = async () =>
  within(await table())
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent);
const search = () => screen.getByRole('textbox', { name: 'Search' });

describe('My tickets', () => {
  it('opens on the open tickets: scope mine, status open, in the branch time zone', async () => {
    const api = makeApi();
    renderList(api);
    expect(await numbers()).toEqual(['TKT26/1001/42']);
    expect(api.listTickets).toHaveBeenCalledWith({
      scope: 'mine',
      status: 'open',
      page: 1,
      pageSize: 25,
    });
    const row = within(await table()).getAllByRole('row')[1];
    expect(row).toBeDefined();
    const cells = within(row as HTMLElement);
    expect(cells.getByText('Workforce')).toBeTruthy();
    expect(cells.getByText('Open')).toBeTruthy();
    expect(cells.getByText('22 Nov 2026, 01:30')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'My tickets' })).toBeTruthy();
  });

  it('shows every status on All, and opens a ticket from its link', async () => {
    const api = makeApi();
    const onOpen = renderList(api);
    await table();
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(async () => {
      expect(await numbers()).toEqual(['TKT26/1001/42', 'TKT26/1001/41', 'TKT26/1001/40']);
    });
    expect(api.listTickets).toHaveBeenLastCalledWith({
      scope: 'mine',
      status: undefined,
      page: 1,
      pageSize: 25,
    });
    expect(within(await table()).getByText('In progress')).toBeTruthy();
    expect(within(await table()).getByText('Closed')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'TKT26/1001/41' });
    expect(link).toHaveAttribute('href', '/helpdesk/tickets/t2');
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledWith('t2');
  });

  it('searches the loaded rows only, and says so when nothing matches', async () => {
    const api = makeApi();
    renderList(api);
    fireEvent.click(await screen.findByRole('tab', { name: 'All' }));
    await waitFor(async () => {
      expect(await numbers()).toHaveLength(3);
    });
    const calls = vi.mocked(api.listTickets).mock.calls.length;
    fireEvent.change(search(), { target: { value: 'payslip' } });
    expect(await numbers()).toEqual(['TKT26/1001/40']);
    expect(screen.getByRole('status')).toHaveTextContent('1 of 3 tickets on this page match.');
    fireEvent.change(search(), { target: { value: 'master data' } });
    expect(await numbers()).toEqual(['TKT26/1001/41']);

    fireEvent.change(search(), { target: { value: 'printer' } });
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      'No ticket on this page matches “printer”.',
    );
    // The contract has no text search: typing reads nothing new.
    expect(api.listTickets).toHaveBeenCalledTimes(calls);
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search()).toHaveValue('');
    expect(await numbers()).toHaveLength(3);
  });

  it('shows the loading state until the first page arrives', async () => {
    let answer: (value: ListResult) => void = () => undefined;
    const api = makeApi({
      listTickets: vi
        .fn<SupportApi['listTickets']>()
        .mockReturnValue(new Promise((resolve) => (answer = resolve))),
    });
    renderList(api);
    expect(screen.getByText('Loading').closest('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    answer(page([openTicket]));
    expect(await numbers()).toEqual(['TKT26/1001/42']);
  });

  it('says when there are no tickets yet, on either tab', async () => {
    const api = makeApi({
      listTickets: vi.fn<SupportApi['listTickets']>().mockResolvedValue(page([])),
    });
    renderList(api);
    expect(await screen.findByText('You have no open tickets.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    expect(await screen.findByText('You have not raised a ticket yet.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows a failed read with its code, and reads again on Retry', async () => {
    const listTickets = vi
      .fn<SupportApi['listTickets']>()
      .mockResolvedValueOnce({
        ok: false,
        failure: { code: 'AUTH-005', message: 'You do not have access.' },
      })
      .mockResolvedValue(page([openTicket]));
    renderList(makeApi({ listTickets }));
    expect(await screen.findByText('The tickets could not be loaded. Code AUTH-005')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await numbers()).toEqual(['TKT26/1001/42']);
    expect(listTickets).toHaveBeenCalledTimes(2);
  });

  it('pages through more than 25 tickets', async () => {
    const listTickets = vi
      .fn<SupportApi['listTickets']>()
      .mockImplementation((query) =>
        Promise.resolve(page([query.page === 1 ? openTicket : workedOn], 30)),
      );
    renderList(makeApi({ listTickets }));
    await table();
    const pager = within(screen.getByRole('navigation', { name: 'Pages' }));
    expect(pager.getByText('Page 1 of 2')).toBeTruthy();
    expect(pager.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    fireEvent.click(pager.getByRole('button', { name: 'Next page' }));
    await waitFor(async () => {
      expect(await numbers()).toEqual(['TKT26/1001/41']);
    });
    expect(listTickets).toHaveBeenLastCalledWith({
      scope: 'mine',
      status: 'open',
      page: 2,
      pageSize: 25,
    });
  });
});

describe('Ticket detail', () => {
  it('shows an open ticket with its details, history and the way back', async () => {
    const api = makeApi();
    const onBack = renderDetail(api);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Ticket TKT26/1001/42' }),
    ).toBeTruthy();
    expect(api.getTicket).toHaveBeenCalledWith('t1');
    const ticketRegion = screen.getByRole('region', { name: 'Ticket TKT26/1001/42' });
    // Focus moves in an effect after the ticket is drawn, so wait for it.
    await waitFor(() => expect(document.activeElement).toBe(ticketRegion));
    const details = within(ticketRegion);
    expect(details.getByText('Open')).toBeTruthy();
    expect(details.getByText('Workforce')).toBeTruthy();
    expect(details.getByText('Transaction error')).toBeTruthy();
    expect(details.getByText('High')).toBeTruthy();
    expect(details.getByText('The leave form fails on save.')).toBeTruthy();
    expect(details.getByText('No attachments.')).toBeTruthy();
    expect(details.getByText('22 Nov 2026, 01:30')).toBeTruthy();
    const history = within(details.getByRole('list', { name: 'History' }));
    expect(history.getByText('21 Nov 2026, 14:44 · Open · Asha Rao')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /reply|reopen/i })).toBeNull();
    const back = details.getByRole('link', { name: 'Back to My tickets' });
    expect(back).toHaveAttribute('href', '/helpdesk/tickets');
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows a ticket in progress, with its history oldest first and the desk note', async () => {
    renderDetail(
      makeApi({
        getTicket: vi.fn<SupportApi['getTicket']>().mockResolvedValue({
          ok: true,
          data: ticket({
            status: 'in-progress',
            history: [
              {
                at: '2026-11-22T05:00:00.000Z',
                status: 'in-progress',
                note: 'Looking at the leave rules.',
                by: 'Desk Agent',
              },
              { at: '2026-11-21T09:14:00.000Z', status: 'open', note: null, by: 'Asha Rao' },
            ],
          }),
        }),
      }),
    );
    const history = within(await screen.findByRole('list', { name: 'History' }));
    const entries = history.getAllByRole('listitem').map((item) => item.textContent);
    expect(entries).toEqual([
      '21 Nov 2026, 14:44 · Open · Asha Rao',
      '22 Nov 2026, 10:30 · In progress · Desk AgentLooking at the leave rules.',
    ]);
    expect(
      within(screen.getByRole('region', { name: 'Ticket TKT26/1001/42' })).getAllByText(
        'In progress',
      ).length,
    ).toBeGreaterThan(0);
  });

  it('shows a closed ticket as closed, with nothing to act on', async () => {
    renderDetail(
      makeApi({
        getTicket: vi
          .fn<SupportApi['getTicket']>()
          .mockResolvedValue({ ok: true, data: ticket({ status: 'closed' }) }),
      }),
    );
    const region = await screen.findByRole('region', { name: 'Ticket TKT26/1001/42' });
    expect(within(region).getByText('Closed')).toBeTruthy();
    expect(within(region).queryByRole('button')).toBeNull();
  });

  it('links each attachment to its download route', async () => {
    renderDetail(
      makeApi({
        getTicket: vi.fn<SupportApi['getTicket']>().mockResolvedValue({
          ok: true,
          data: ticket({
            attachments: [
              { id: 'a1', name: 'error.png', size: 2048, contentType: 'image/png' },
              { id: 'a 2', name: 'log.txt', size: 3 * 1024 * 1024, contentType: 'text/plain' },
            ],
          }),
        }),
      }),
    );
    const list = within(await screen.findByRole('list', { name: 'Attachments' }));
    const png = list.getByRole('link', { name: 'error.png (2 KB)' });
    expect(png).toHaveAttribute('href', '/v1/support/tickets/t1/attachments/a1');
    expect(png).toHaveAttribute('download', 'error.png');
    expect(list.getByRole('link', { name: 'log.txt (3.0 MB)' })).toHaveAttribute(
      'href',
      '/v1/support/tickets/t1/attachments/a%202',
    );
  });

  it('shows the loading state while the ticket is read', async () => {
    let answer: (value: OneResult) => void = () => undefined;
    renderDetail(
      makeApi({
        getTicket: vi
          .fn<SupportApi['getTicket']>()
          .mockReturnValue(new Promise((resolve) => (answer = resolve))),
      }),
    );
    expect(screen.getByText('Loading').closest('[aria-busy="true"]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Ticket' })).toBeTruthy();
    answer({ ok: true, data: openTicket });
    expect(await screen.findByRole('region', { name: 'Ticket TKT26/1001/42' })).toBeTruthy();
  });

  it("shows someone else's ticket (WRITE-002) as not found", async () => {
    renderDetail(
      makeApi({
        getTicket: vi.fn<SupportApi['getTicket']>().mockResolvedValue({
          ok: false,
          failure: { code: 'WRITE-002', message: 'Not found.' },
        }),
      }),
    );
    const region = await screen.findByRole('region', { name: 'Ticket not found' });
    expect(screen.getByRole('heading', { level: 1, name: 'Ticket not found' })).toBeTruthy();
    expect(
      within(region).getByText('This ticket does not exist, or it is not one of yours.'),
    ).toBeTruthy();
    expect(within(region).getByRole('link', { name: 'Back to My tickets' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(region));
  });

  it('shows another failure with its code and reads again on Retry', async () => {
    const getTicket = vi
      .fn<SupportApi['getTicket']>()
      .mockResolvedValueOnce({ ok: false, failure: { code: 'SYS-001', message: 'Down.' } })
      .mockResolvedValue({ ok: true, data: openTicket });
    renderDetail(makeApi({ getTicket }));
    expect(await screen.findByText('The ticket could not be loaded. Code SYS-001')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Ticket TKT26/1001/42' })).toBeTruthy();
    expect(getTicket).toHaveBeenCalledTimes(2);
  });
});
