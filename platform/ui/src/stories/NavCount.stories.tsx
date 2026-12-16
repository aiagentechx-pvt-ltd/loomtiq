import type { Meta, StoryObj } from '@storybook/react-vite';
import { UiKitProvider } from '../provider/ui-provider';
import { ScreenMenu } from '../shell/layout/parts/side-list';
import { deriveNav } from '../shell/layout/nav-model';
import type { NavGroup } from '../shell/nav-types';
import { RailPart } from '../shell/layout/parts/rail';

const navigation: NavGroup[] = [
  {
    key: 'connectors',
    labelKey: 'nav.purchasing',
    links: [
      { key: 'inbound', labelKey: 'nav.purchasing.receipt', count: 16 },
      { key: 'orders', labelKey: 'nav.purchasing.orders' },
    ],
  },
];

function NavCountDemo({ rail }: { rail?: 'icons' | 'labels' }) {
  const nav = deriveNav(navigation, {}, 'inbound');
  if (rail) {
    return (
      <RailPart
        nav={nav}
        selectedKey="inbound"
        onPick={() => undefined}
        side="start"
        rail={rail}
        colour="teal"
        collapsed={false}
      />
    );
  }
  return (
    <ScreenMenu
      nav={nav}
      grouped={false}
      collapsed={false}
      selectedKey="inbound"
      onPick={() => undefined}
    />
  );
}

const meta: Meta<typeof NavCountDemo> = {
  title: 'NavCount',
  component: NavCountDemo,
  decorators: [
    (Story) => (
      <UiKitProvider>
        <Story />
      </UiKitProvider>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof meta>;

export const FlyOutRow: Story = { args: {} };

export const RailIcon: Story = { args: { rail: 'icons' } };
