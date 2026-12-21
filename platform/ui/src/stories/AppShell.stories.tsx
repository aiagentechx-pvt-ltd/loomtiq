import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, type ReactNode } from 'react';
import type { NavGroup } from '../shell/nav-types';
import {
  layoutPresets,
  type ChromeColour,
  type LayoutPatch,
  type NavLayoutId,
  type PresetKey,
} from '../shell/layout/config';
import { LayoutProvider } from '../shell/layout/layout-provider';
import { sampleNavigation } from '../shell/layout/screen/sample';
import { DisabledReason } from '../components/disabled-reason';
import { PageFrame } from '../shell/page-frame';
import { AppShell } from '../shell/shell';

/** Each story starts from its own layout and keeps edits for the session only. */
const sessionOnly = { getItem: () => null, setItem: () => undefined };

const meta: Meta<typeof AppShell> = {
  title: 'AppShell',
  component: AppShell,
  decorators: [
    (Story, context) => {
      // The layout carries its own theme and density, so it starts from the toolbar and the
      // story's own layout (a preset, a side) is laid over that. A toolbar change remounts it.
      const scheme = context.globals['colorScheme'] === 'dark' ? 'dark' : 'light';
      const density = context.globals['density'];
      const fromToolbar: LayoutPatch = {
        theme: scheme,
        density: density === 'comfortable' || density === 'spacious' ? density : 'compact',
      };
      const own = context.parameters['shellLayout'] as LayoutPatch | undefined;
      return (
        <LayoutProvider
          key={`${fromToolbar.theme}-${fromToolbar.density}`}
          storage={sessionOnly}
          initialLayout={{ ...fromToolbar, ...own, aside: own?.aside }}
        >
          <Story />
        </LayoutProvider>
      );
    },
  ],
};
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Story-only sample menu. The product builds its menu from its route registry; Storybook must
 * not import `products/`.
 */
const only = (key: string) => sampleNavigation.filter((group) => group.key === key);
const navigation: NavGroup[] = [
  {
    key: 'home',
    iconKey: 'home',
    fixed: true,
    labelKey: 'nav.home',
    links: [{ key: 'home', labelKey: 'nav.home' }],
  },
  {
    key: 'purchasing',
    iconKey: 'purchasing',
    labelKey: 'nav.purchasing',
    links: [],
    sections: [
      {
        key: 'purchasing-master',
        labelKey: 'nav.purchasing.master',
        links: [{ key: 'suppliers', labelKey: 'nav.masterData.suppliers' }],
      },
      {
        key: 'purchasing-transaction',
        labelKey: 'nav.purchasing.transaction',
        links: [
          { key: 'purchase-requisitions', labelKey: 'nav.purchasing.requisition' },
          { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
          { key: 'goods-receipts', labelKey: 'nav.purchasing.receipt' },
          { key: 'purchase-invoices', labelKey: 'nav.purchasing.invoice' },
        ],
      },
      {
        key: 'purchasing-reports',
        labelKey: 'nav.purchasing.reports',
        links: [{ key: 'purchase-register', labelKey: 'nav.purchasing.register' }],
      },
    ],
  },
  ...only('inventory'),
  ...only('production'),
  ...only('sales'),
  ...only('finance'),
  {
    key: 'assembly',
    iconKey: 'assembly',
    category: 'operations',
    labelKey: 'nav.assembly',
    links: [{ key: 'assembly-home', labelKey: 'nav.assembly' }],
  },
  {
    key: 'processing',
    iconKey: 'processing',
    labelKey: 'nav.processing',
    links: [{ key: 'processing-lots', labelKey: 'nav.processing.lots' }],
  },
  {
    key: 'logistics',
    iconKey: 'logistics',
    labelKey: 'nav.logistics',
    links: [{ key: 'shipments', labelKey: 'nav.logistics.shipments' }],
  },
  {
    key: 'more',
    iconKey: 'more',
    pinned: true,
    labelKey: 'nav.more',
    links: [{ key: 'more-home', labelKey: 'nav.more' }],
  },
];

const base = {
  navigation,
  products: [
    { id: 'loomtiq', labelKey: 'shell.product.loomtiq' as const, current: true },
    { id: 'sample-a', labelKey: 'shell.product.sampleA' as const },
    { id: 'sample-b', labelKey: 'shell.product.sampleB' as const },
  ],
  scope: {
    company: 'Sample Industries',
    branch: 'Riverside plant',
    branches: [
      { id: 'k1', label: 'Riverside plant' },
      { id: 'k2', label: 'Northgate plant' },
    ],
    activeBranchId: 'k1',
  },
  notifications: { unread: 0, rows: [] },
  userName: 'Priya Nair',
  userRole: 'Planner',
  screenKey: 'nav.purchasing.orders' as const,
  moduleKey: 'nav.purchasing' as const,
  selectedKey: 'purchase-orders',
  globalSearch: true,
  year: {
    years: [
      { id: 'fy27', label: 'FY 2026–27' },
      { id: 'fy26', label: 'FY 2025–26', closed: true },
      { id: 'fy25', label: 'FY 2024–25', closed: true },
    ],
    currentId: 'fy27',
  },
  onCreate: () => undefined,
  modules: {
    pinned: [
      'purchasing',
      'inventory',
      'production',
      'sales',
      'finance',
      'assembly',
      'processing',
      'logistics',
    ],
    onPinChange: () => undefined,
  },
  statusBar: {
    environment: 'Production',
    businessDate: '18/11/2026',
    version: '4.12',
    onHelpdesk: () => undefined,
    onHelp: () => undefined,
  },
};

/** Sample data for the stories, not product copy. */
const sample = {
  aside: 'Context for the selected order sits here, beside the work.',
  body: 'The page content goes here.',
  action: 'New order',
  count: '12 orders',
  subtitle: 'Everything arriving this week, from the order to the receipt, in one place.',
  secondaryAction: 'Upload a list of expected orders',
  disabledAction: 'New expected order',
  disabledReason: 'Creating an expected order here is not built yet.',
};

function SamplePage({ withAside = false }: { withAside?: boolean }) {
  return (
    <PageFrame
      crumbs={[{ labelKey: 'nav.purchasing' }, { labelKey: 'nav.purchasing.orders' }]}
      titleKey="nav.purchasing.orders"
      detail={sample.count}
      aside={
        withAside
          ? {
              titleKey: 'nav.purchasing.orders',
              content: <p>{sample.aside}</p>,
            }
          : undefined
      }
      footerStart={sample.count}
      footer={<button type="button">{sample.action}</button>}
    >
      <p>{sample.body}</p>
    </PageFrame>
  );
}

const page = <SamplePage />;

/** A title with a subtitle and header actions: beside the title when wide, under it when narrow. */
function HeadingWithActionsPage() {
  return (
    <PageFrame
      crumbs={[{ labelKey: 'nav.purchasing' }, { labelKey: 'nav.purchasing.orders' }]}
      titleKey="nav.purchasing.orders"
      subtitle={sample.subtitle}
      actions={
        <span className="lq-page-actions">
          <button type="button">{sample.secondaryAction}</button>
          <DisabledReason primary reason={sample.disabledReason}>
            {sample.disabledAction}
          </DisabledReason>
        </span>
      }
    >
      <p>{sample.body}</p>
    </PageFrame>
  );
}

export const LaptopExpanded: Story = { args: { ...base, children: page } };
export const LaptopRail: Story = {
  args: { ...base, children: page },
  parameters: { shellLayout: { collapsed: true } },
};
/** Take its screenshots at 1440 (actions beside the title) and 768 (actions under it). */
export const HeadingWithActions: Story = {
  args: { ...base, children: <HeadingWithActionsPage /> },
};
export const SkipLink: Story = { args: { ...base, children: page } };

/** A preset's own layout, with the side panel open so the whole frame shows. */
function presetStory(key: PresetKey): Story {
  const patch = layoutPresets.find((preset) => preset.key === key)?.patch ?? {};
  return {
    args: { ...base, children: <SamplePage withAside /> },
    parameters: { shellLayout: { ...patch, aside: { ...patch.aside, open: true } } },
  };
}
export const PresetClassic: Story = presetStory('classic');
export const PresetCompact: Story = presetStory('compact');
export const PresetLight: Story = presetStory('light');
export const PresetDefault: Story = presetStory('default');
export const PresetFocus: Story = presetStory('focus');

/** One story per available row of the layout table, with the side panel open so the whole frame shows. */
function layoutStory(nav: NavLayoutId): Story {
  return {
    args: { ...base, children: <SamplePage withAside /> },
    parameters: { shellLayout: { nav, aside: { open: true } } },
  };
}
export const LayoutL: Story = layoutStory('L');
export const LayoutA: Story = layoutStory('A');
export const LayoutB: Story = layoutStory('B');
export const LayoutC: Story = layoutStory('C');
export const LayoutD: Story = layoutStory('D');
export const LayoutE: Story = layoutStory('E');
export const LayoutF: Story = layoutStory('F');
export const LayoutG: Story = layoutStory('G');
/** Design shell: icon rail only (layout G), at desktop width. */
export const LayoutGRail: Story = {
  args: { ...base, children: page },
  parameters: { shellLayout: { nav: 'G', rail: 'icons' } },
  globals: { viewport: { value: 'desktop', isRotated: false } },
};
/** Design shell: fly-out kept open and pushing the page. */
export const LayoutGPinned: Story = {
  args: { ...base, children: page },
  parameters: { shellLayout: { nav: 'G', rail: 'icons', navPinned: true } },
  globals: { viewport: { value: 'desktop', isRotated: false } },
};
/** Design shell: fly-out open as an overlay below 1280 px. */
export const LayoutGPinnedTablet: Story = {
  args: { ...base, children: page },
  parameters: { shellLayout: { nav: 'G', rail: 'icons', navPinned: true } },
  globals: { viewport: { value: 'tablet', isRotated: false } },
};
export const LayoutH: Story = layoutStory('H');
export const LayoutJ: Story = layoutStory('J');
export const LayoutK: Story = layoutStory('K');

/** The header and the rail painted with one colour set, with the side panel open so the whole frame shows. */
function chromeStory(topColour: ChromeColour, railColour: ChromeColour = topColour): Story {
  return {
    args: { ...base, children: <SamplePage withAside /> },
    parameters: { shellLayout: { topColour, railColour, aside: { open: true } } },
  };
}
export const ChromeInk: Story = chromeStory('ink');
export const ChromeCloud: Story = chromeStory('cloud');
export const ChromeMist: Story = chromeStory('mist');
export const ChromeDeep: Story = chromeStory('deep');
export const ChromeBright: Story = chromeStory('bright');
export const ChromeDarkTeal: Story = chromeStory('dark-teal');
export const ChromeGraphite: Story = chromeStory('graphite');
export const ChromeStone: Story = chromeStory('stone');
export const ChromeMixed: Story = chromeStory('deep', 'cloud');

export const NavigationOnTheRight: Story = {
  args: { ...base, children: page },
  parameters: { shellLayout: { navSide: 'end' } },
};

/** Below 992px the navigation folds into a drawer. Set the viewport from the toolbar if it is not narrow. */
export const NarrowViewport: Story = {
  args: { ...base, children: <SamplePage withAside /> },
  globals: { viewport: { value: 'mobile2', isRotated: false } },
};

export const DarkTheme: Story = {
  args: { ...base, children: page },
  parameters: { shellLayout: { theme: 'dark' } },
};

export const PageWithSidePanel: Story = {
  args: { ...base, children: <SamplePage withAside /> },
  parameters: { shellLayout: { aside: { open: true } } },
};

export const SidePanelOverlay: Story = {
  args: { ...base, children: <SamplePage withAside /> },
  parameters: { shellLayout: { aside: { open: true, mode: 'overlay' } } },
};

/** The page title and action bar sit in the shell's header and footer slots. */
export const PageChromeInShell: Story = {
  args: { ...base, children: page },
  parameters: { shellLayout: { pageChrome: 'shell' } },
};

/** The page title and action bar stay inside the page. */
/** A long user name, as the web app passes the email: the header stays one row and cuts it. */
export const LongUserName: Story = {
  args: { ...base, userName: 'firstname.lastname.longer@example-company.test', children: page },
};

export const PageChromeInPage: Story = {
  args: { ...base, children: page },
  parameters: { shellLayout: { pageChrome: 'page' } },
};

/** The year states of the "Change financial year" canvas page (8), for the screenshots. */
export const YearOneOnly: Story = {
  args: {
    ...base,
    year: { years: [{ id: 'fy27', label: 'FY 2026–27' }], currentId: 'fy27' },
    children: page,
  },
};
export const YearClosedViewOnly: Story = {
  args: {
    ...base,
    year: {
      ...base.year,
      currentId: 'fy26',
      switched: { key: 1, year: 'FY 2025–26', fromId: 'fy27' },
    },
    children: page,
  },
};
export const YearMoved: Story = {
  args: {
    ...base,
    year: {
      ...base.year,
      switched: {
        key: 1,
        year: 'FY 2026–27',
        fromId: null,
        notice: 'FY 2025–26 closed. Now in FY 2026–27',
      },
    },
    children: page,
  },
};

/**
 * Opens the header search as Ctrl+K does and types `query` into it, so a story shows the open
 * list. Clicking elsewhere closes it, as it would for a user.
 */
function OpenSearch({ query, children }: { query: string; children: ReactNode }) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
      const field = document.querySelector<HTMLInputElement>('input[role="combobox"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (field && setValue && query !== '') {
        setValue.call(field, query);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  return children;
}

function searchStory(query: string): Story {
  return {
    args: { ...base, children: page },
    decorators: [
      (Story) => (
        <OpenSearch query={query}>
          <Story />
        </OpenSearch>
      ),
    ],
  };
}
/** Ctrl+K with nothing typed: every screen the user holds, with its module. */
export const GlobalSearchOpen: Story = searchStory('');
/** "purchas" lists the screens named for it first, then the Purchasing module's other screens. */
export const GlobalSearchFiltered: Story = searchStory('purchas');
export const GlobalSearchNoMatch: Story = searchStory('payroll');
