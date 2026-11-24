import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, type ReactNode } from 'react';
import { HelpdeskMenuButton } from '@loomtiq/ui/shell';
import { HelpdeskPanel } from './helpdesk-panel';
import type { SupportApi, Ticket } from './support-api';

/** Sample data for the stories, not product data. */
const MODULES = [
  { id: 'workforce', label: 'Workforce' },
  { id: 'master-data', label: 'Master data' },
  { id: 'access', label: 'Administration' },
];

const raised: Ticket = {
  id: 't43',
  number: 'TKT26/1001/43',
  employee: { code: 'E1001', name: 'Priya Nair' },
  branchId: null,
  module: 'workforce',
  moduleLabel: 'Workforce',
  category: 'application-issue',
  description: 'The leave form shows "Something went wrong" when I save a half day.',
  priority: 'medium',
  status: 'open',
  context: { screen: '/workforce/leave', recordRef: null, requestId: null },
  attachments: [],
  history: [],
  createdAt: '2026-11-24T04:12:00.000Z',
  updatedAt: '2026-11-24T04:12:00.000Z',
  version: 1,
};

const never = () => new Promise<never>(() => undefined);

function api(overrides: Partial<SupportApi> = {}): SupportApi {
  return {
    listTickets: never,
    getTicket: never,
    async createTicket() {
      return { ok: true, data: raised };
    },
    changeStatus: never,
    async uploadAttachment(file) {
      return {
        ok: true,
        data: { id: `id-${file.name}`, name: file.name, size: file.size, contentType: file.type },
      };
    },
    ...overrides,
  };
}

const TYPED = 'The leave form shows "Something went wrong" when I save a half day.';

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent?.trim() === name,
  );
}

function type(text: string) {
  const field = document.querySelector<HTMLTextAreaElement>('textarea');
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (field && setValue) {
    setValue.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/**
 * Plays the steps a person would take once the story has drawn, so each frame's state shows
 * without props that exist only for stories.
 */
function Steps({ steps, children }: { steps: (() => void)[]; children: ReactNode }) {
  useEffect(() => {
    const timers = steps.map((step, index) => window.setTimeout(step, 400 + index * 300));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [steps]);
  return children;
}

function panel(source: SupportApi, steps: (() => void)[] = []) {
  return (
    <Steps steps={steps}>
      <HelpdeskPanel
        open
        api={source}
        modules={MODULES}
        defaultModule="workforce"
        onClose={() => undefined}
        myTickets={{ href: '#', open: () => undefined }}
      />
    </Steps>
  );
}

const meta = {
  title: 'Helpdesk/Raise a ticket',
  parameters: { layout: 'padded' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** 1.1 The footer Helpdesk menu, open. */
export const TicketMenu: Story = {
  render: () => (
    <Steps steps={[() => buttonNamed('Helpdesk')?.click()]}>
      <div style={{ paddingTop: 120 }}>
        <HelpdeskMenuButton
          items={[
            { key: 'raise', label: 'Raise a ticket' },
            { key: 'mine', label: 'My tickets', count: 3, countLabel: '3 open' },
          ]}
          onChoose={() => undefined}
        />
      </div>
    </Steps>
  ),
};
/** 1.2 New ticket, nothing typed. The module is the one of the screen the person is on. */
export const TicketEmpty: Story = { render: () => panel(api()) };
export const TicketFilled: Story = { render: () => panel(api(), [() => type(TYPED)]) };
export const TicketSending: Story = {
  render: () =>
    panel(api({ createTicket: never }), [
      () => type(TYPED),
      () => buttonNamed('Raise ticket')?.click(),
    ]),
};
export const TicketRaised: Story = {
  render: () => panel(api(), [() => type(TYPED), () => buttonNamed('Raise ticket')?.click()]),
};
/** 2.1 Something missing: Raise pressed with the description empty. */
export const TicketMissing: Story = {
  render: () => panel(api(), [() => buttonNamed('Raise ticket')?.click()]),
};
/** 2.2 Closing with text typed asks first. */
export const TicketDiscard: Story = {
  render: () => panel(api(), [() => type(TYPED), () => buttonNamed('Close')?.click()]),
};
