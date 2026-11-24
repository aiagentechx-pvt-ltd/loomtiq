import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, type ReactNode } from 'react';
import { MyTicketsScreen } from './my-tickets-screen';
import type { SupportApi, Ticket } from './support-api';
import { TicketDetailScreen } from './ticket-detail-screen';

/** Sample tickets for the stories, not product data. */
function ticket(overrides: Partial<Ticket>): Ticket {
  return {
    id: 't42',
    number: 'TKT26/1001/42',
    employee: { code: 'E1001', name: 'Priya Nair' },
    branchId: null,
    module: 'workforce',
    moduleLabel: 'Workforce',
    category: 'transaction-error',
    description: 'The leave form shows "Something went wrong" when I save a half day.',
    priority: 'high',
    status: 'open',
    context: { screen: '/workforce/leave', recordRef: null, requestId: null },
    attachments: [],
    history: [{ at: '2026-11-24T04:12:00.000Z', status: 'open', note: null, by: 'Priya Nair' }],
    createdAt: '2026-11-24T04:12:00.000Z',
    updatedAt: '2026-11-24T04:12:00.000Z',
    version: 1,
    ...overrides,
  };
}

const justRaised = ticket({});
const inProgress = ticket({
  id: 't41',
  number: 'TKT26/1001/41',
  module: 'master-data',
  moduleLabel: 'Master data',
  category: 'access',
  description: 'I cannot open the branch list since this morning.',
  priority: 'medium',
  status: 'in-progress',
  attachments: [
    { id: 'a1', name: 'branch-list-error.png', size: 184_320, contentType: 'image/png' },
    { id: 'a2', name: 'steps.txt', size: 2_048, contentType: 'text/plain' },
  ],
  history: [
    {
      at: '2026-11-23T09:40:00.000Z',
      status: 'in-progress',
      note: 'Checking your branch assignment.',
      by: 'Support desk',
    },
    { at: '2026-11-23T06:05:00.000Z', status: 'open', note: null, by: 'Priya Nair' },
  ],
  createdAt: '2026-11-23T06:05:00.000Z',
  updatedAt: '2026-11-23T09:40:00.000Z',
});
const closed = ticket({
  id: 't40',
  number: 'TKT26/1001/40',
  category: 'how-to',
  description: 'How do I print last month’s payslip?',
  priority: 'low',
  status: 'closed',
  history: [
    {
      at: '2026-11-20T11:00:00.000Z',
      status: 'closed',
      note: 'Payslips are under Workforce, Payslips, Print.',
      by: 'Support desk',
    },
    { at: '2026-11-19T08:30:00.000Z', status: 'open', note: null, by: 'Priya Nair' },
  ],
  createdAt: '2026-11-19T08:30:00.000Z',
  updatedAt: '2026-11-20T11:00:00.000Z',
});
const all = [justRaised, inProgress, closed];

const never = () => new Promise<never>(() => undefined);

function api(overrides: Partial<SupportApi> = {}): SupportApi {
  return {
    async listTickets(query) {
      const rows = query.status ? all.filter((row) => row.status === query.status) : all;
      return { ok: true, data: { rows, total: rows.length } };
    },
    async getTicket(id) {
      const found = all.find((row) => row.id === id);
      return found
        ? { ok: true, data: found }
        : { ok: false, failure: { code: 'WRITE-002', message: 'Not found.' } };
    },
    createTicket: never,
    changeStatus: never,
    uploadAttachment: never,
    ...overrides,
  };
}

const noTickets = api({
  async listTickets() {
    return { ok: true, data: { rows: [], total: 0 } };
  },
});

/**
 * Clicks the All tab, then types into the search, once the list has drawn, so a story can show
 * those states without props that exist only for stories.
 */
function Drive({
  all: showAll,
  search,
  children,
}: {
  all?: boolean;
  search?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (showAll) {
        [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
          .find((tab) => tab.textContent === 'All')
          ?.click();
      }
      const field = document.querySelector<HTMLInputElement>('input[aria-label="Search"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (search && field && setValue) {
        setValue.call(field, search);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [showAll, search]);
  return children;
}

const list = (source: SupportApi, drive: { all?: boolean; search?: string } = {}) => (
  <Drive {...drive}>
    <MyTicketsScreen api={source} ticketHref={(id) => `#${id}`} onOpen={() => undefined} />
  </Drive>
);

const detail = (source: SupportApi, ticketId: string) => (
  <TicketDetailScreen api={source} ticketId={ticketId} listHref="#" onBack={() => undefined} />
);

const meta = {
  title: 'Helpdesk/My tickets',
  parameters: { layout: 'padded' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** 1.1 Open tickets, one just raised. */
export const TicketsOpen: Story = { render: () => list(api()) };
export const TicketsAll: Story = { render: () => list(api(), { all: true }) };
/** 1.3 The search filters the rows already loaded; the contract has no text search. */
export const TicketsNoMatch: Story = {
  render: () => list(api(), { all: true, search: 'printer' }),
};
export const TicketsLoading: Story = { render: () => list(api({ listTickets: never })) };
export const TicketsNone: Story = { render: () => list(noTickets, { all: true }) };
export const TicketsFailed: Story = {
  render: () =>
    list(
      api({
        async listTickets() {
          return { ok: false, failure: { code: 'SYS-001', message: 'The service is down.' } };
        },
      }),
    ),
};

export const TDetailOpen: Story = { render: () => detail(api(), 't42') };
export const TDetailProgress: Story = { render: () => detail(api(), 't41') };
export const TDetailClosed: Story = { render: () => detail(api(), 't40') };
export const TDetailLoading: Story = { render: () => detail(api({ getTicket: never }), 't42') };
/** Someone else's ticket answers WRITE-002, shown as not found. */
export const TDetailNotFound: Story = { render: () => detail(api(), 'someone-elses') };
