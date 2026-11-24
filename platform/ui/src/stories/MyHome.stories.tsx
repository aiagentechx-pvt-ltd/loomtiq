import type { Meta, StoryObj } from '@storybook/react-vite';
import { useMemo, useState } from 'react';
import { ScreensBody, WorkingContextBody } from '../shell/home/cards';
import type { HomeLayout, HomeWidget } from '../shell/home/model';
import { QuickAccess, type QuickAccessItem } from '../shell/home/quick-access';
import { RecentBody, type RecentRow } from '../shell/home/recent';
import { TicketsBody, type TicketRow } from '../shell/home/tickets';
import { sampleNavigation } from '../shell/layout/screen/sample';
import { MyHome } from '../shell/my-home';

const moduleScreens = (key: string) =>
  function ModuleScreens() {
    return (
      <ScreensBody
        navigation={sampleNavigation.filter((group) => group.key === key)}
        onNavigate={() => undefined}
      />
    );
  };

function SampleContext() {
  return (
    <WorkingContextBody
      facts={[
        { labelKey: 'shell.home.company', value: 'Northwind Foods' },
        { labelKey: 'shell.home.branch', value: 'Crestview' },
        { labelKey: 'shell.home.financialYear', value: '2026-27' },
      ]}
    />
  );
}

const quickScreens: QuickAccessItem[] = sampleNavigation.flatMap((group) =>
  group.links.map((link) => ({
    key: `${group.key}.${link.key}`,
    labelKey: link.labelKey,
    ...(group.iconKey ? { iconKey: group.iconKey } : {}),
  })),
);

function SampleQuickAccess() {
  const [keys, setKeys] = useState(() => quickScreens.slice(9, 16).map((item) => item.key));
  return (
    <QuickAccess
      placed={keys.flatMap((key) => quickScreens.filter((item) => item.key === key))}
      available={quickScreens}
      limit={12}
      onOpen={() => undefined}
      onChange={setKeys}
    />
  );
}

function SampleScreens() {
  return <ScreensBody navigation={sampleNavigation} onNavigate={() => undefined} />;
}

/** Sample widgets: the working context, every screen, and one widget per module. */
const widgets: readonly HomeWidget[] = [
  {
    id: 'working-context',
    labelKey: 'shell.home.context',
    screenKey: null,
    defaultSpan: 12,
    component: SampleContext,
  },
  {
    id: 'quick-access',
    labelKey: 'shell.home.quickAccess',
    screenKey: null,
    defaultSpan: 5,
    component: SampleQuickAccess,
  },
  {
    id: 'your-screens',
    labelKey: 'shell.home.screens',
    screenKey: null,
    defaultSpan: 12,
    component: SampleScreens,
  },
  ...(['sales', 'purchasing', 'production', 'packing'] as const).map((key): HomeWidget => ({
    id: key,
    labelKey: `nav.${key}`,
    screenKey: `${key}.orders`,
    defaultSpan: 6,
    component: moduleScreens(key),
  })),
];

function Broken(): never {
  throw new Error('Sample failure');
}

/** The sample widgets with Sales replaced by one that fails, to show "Did not load". */
const failingWidgets: readonly HomeWidget[] = widgets.map((widget) =>
  widget.id === 'sales' ? { ...widget, component: Broken } : widget,
);

const recentNow = '2026-11-24T06:30:00Z';
const recentItems: readonly RecentRow[] = [
  {
    key: 'users/104382',
    kind: 'record',
    label: '104382',
    detail: 'Users',
    at: '2026-11-24T04:22:00Z',
    href: '#',
  },
  { key: 'roles', kind: 'screen', label: 'Roles', at: '2026-11-24T03:40:00Z', href: '#' },
  {
    key: 'branches/HYD',
    kind: 'record',
    label: 'HYD',
    detail: 'Branches',
    at: '2026-11-23T09:10:00Z',
    href: '#',
  },
  { key: 'branches', kind: 'screen', label: 'Branches', at: '2026-11-10T09:10:00Z', href: '#' },
];

const recentWidget = (items: readonly RecentRow[]): HomeWidget => ({
  id: 'recent',
  labelKey: 'shell.home.recent',
  screenKey: null,
  defaultSpan: 5,
  flush: true,
  component: function SampleRecent() {
    return <RecentBody items={items} now={recentNow} onOpen={() => undefined} />;
  },
});

const ticketItems: readonly TicketRow[] = [
  { id: 't3', number: 'TKT26/1001/43', status: 'in-progress', updatedAt: '2026-11-24T04:05:00Z' },
  { id: 't2', number: 'TKT26/1001/42', status: 'open', updatedAt: '2026-11-23T10:40:00Z' },
  { id: 't1', number: 'TKT26/1001/38', status: 'resolved', updatedAt: '2026-11-12T06:15:00Z' },
];

const ticketsWidget = (tickets: readonly TicketRow[] | undefined): HomeWidget => ({
  id: 'my-tickets',
  labelKey: 'shell.home.tickets',
  screenKey: null,
  defaultSpan: 5,
  flush: true,
  component: function SampleTickets() {
    return <TicketsBody tickets={tickets} now={recentNow} />;
  },
});

const ticketsLayout: HomeLayout = {
  widgets: [
    { id: 'sales', span: 7 },
    { id: 'my-tickets', span: 5 },
  ],
  suggestions: 'hidden',
  dismissed: [],
};

const recentLayout: HomeLayout = {
  widgets: [
    { id: 'sales', span: 7 },
    { id: 'recent', span: 5 },
  ],
  suggestions: 'hidden',
  dismissed: [],
};

/** Keeps the layout for the story only, as the host keeps it in the user's preferences. */
function Harness({
  initial,
  loading = false,
  failing = false,
  recent,
  tickets,
}: {
  initial: HomeLayout | null;
  /** Draws the page while the saved layout is still being read. */
  loading?: boolean;
  /** One widget throws, so its card shows "Did not load". */
  failing?: boolean;
  /** Adds the Recent widget, with these items. */
  recent?: readonly RecentRow[];
  /** Adds the My tickets widget, with these tickets; `null` shows it still reading. */
  tickets?: readonly TicketRow[] | null;
}) {
  const [home, setHome] = useState<HomeLayout | null>(initial);
  // One list per story, so each widget keeps its identity between renders.
  const shown = useMemo(
    () => [
      ...(failing ? failingWidgets : widgets),
      ...(recent ? [recentWidget(recent)] : []),
      ...(tickets === undefined ? [] : [ticketsWidget(tickets ?? undefined)]),
    ],
    [failing, recent, tickets],
  );
  return (
    <MyHome
      greeting={{ name: 'Priya Nair', code: '104382', lastSignInAt: '2026-11-22T03:30:00Z' }}
      widgets={shown}
      canUse={() => true}
      home={loading ? undefined : home}
      editable
      onSave={(next) => {
        setHome(next);
        return Promise.resolve();
      }}
    />
  );
}

const meta = {
  title: 'MyHome',
  component: Harness,
  // The shell pads its work area; the story does the same.
  parameters: { layout: 'padded' },
  args: { initial: null },
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithSuggestions: Story = {
  args: {
    initial: {
      widgets: [
        { id: 'working-context', span: 12 },
        { id: 'sales', span: 6 },
      ],
      suggestions: 'shown',
      dismissed: [],
    },
  },
};

export const Empty: Story = {
  args: { initial: { widgets: [], suggestions: 'shown', dismissed: [] } },
};

export const Loading: Story = {
  args: { loading: true },
};

export const WidgetFailed: Story = {
  args: {
    failing: true,
    initial: {
      widgets: [
        { id: 'working-context', span: 12 },
        { id: 'sales', span: 6 },
        { id: 'purchasing', span: 6 },
      ],
      suggestions: 'shown',
      dismissed: [],
    },
  },
};

/** Screens and records opened lately, newest first. */
export const Recent: Story = {
  args: { recent: recentItems, initial: recentLayout },
};

/** Nothing was opened yet. */
export const RecentNothingYet: Story = {
  args: { recent: [], initial: recentLayout },
};

/** No frame draws this widget's body; it follows Recent's rows. */
export const MyTickets: Story = {
  args: { tickets: ticketItems, initial: ticketsLayout },
};

export const MyTicketsNone: Story = {
  args: { tickets: [], initial: ticketsLayout },
};

export const MyTicketsLoading: Story = {
  args: { tickets: null, initial: ticketsLayout },
};
