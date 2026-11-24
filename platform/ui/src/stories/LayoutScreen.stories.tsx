import { useEffect, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { LayoutPatch } from '../shell/layout/config';
import { LayoutProvider, useLayoutDraft } from '../shell/layout/layout-provider';
import { LayoutScreen } from '../shell/layout/screen/layout-screen';
import { sampleNavigation } from '../shell/layout/screen/sample';
import { AppShell } from '../shell/shell';

/** Each story starts from its own layout and keeps edits for the session only. */
const sessionOnly = { getItem: () => null, setItem: () => undefined };

const meta: Meta<typeof LayoutScreen> = {
  title: 'LayoutScreen',
  component: LayoutScreen,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story, context) => {
      // The layout carries its own theme and density, so the toolbar sets where it starts.
      // A toolbar change remounts the provider, which drops the draft.
      const scheme = context.globals['colorScheme'] === 'dark' ? 'dark' : 'light';
      const density = context.globals['density'];
      const fromToolbar: LayoutPatch = {
        theme: scheme,
        density: density === 'comfortable' || density === 'spacious' ? density : 'compact',
      };
      return (
        <LayoutProvider
          key={`${fromToolbar.theme}-${fromToolbar.density}`}
          storage={sessionOnly}
          initialLayout={fromToolbar}
        >
          <Story />
        </LayoutProvider>
      );
    },
  ],
};
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing is changed: Save is off and there is no "Not saved" tag. */
export const Default: Story = {};

/** Opens the draft with one edit, so the screen starts with unsaved changes. */
function ChangedDraft({ children }: { children: ReactNode }) {
  const { set } = useLayoutDraft();
  useEffect(() => {
    set({ topColour: 'deep', density: 'spacious' });
  }, [set]);
  return children;
}

/** A draft that differs from the saved layout: "Not saved" shows and Save is on. */
export const Unsaved: Story = {
  decorators: [
    (Story) => (
      <ChangedDraft>
        <Story />
      </ChangedDraft>
    ),
  ],
};

/** The screen as the app hosts it: inside the shell, which draws the saved layout around it. */
export const InShell: Story = {
  decorators: [
    (Story) => (
      <AppShell
        products={[{ id: 'loomtiq', labelKey: 'shell.product.loomtiq', current: true }]}
        scope={{
          company: 'Demo Industries',
          branch: 'Riverside plant',
          branches: [{ id: 'k1', label: 'Riverside plant' }],
          activeBranchId: 'k1',
        }}
        notifications={{ unread: 0, rows: [] }}
        userName="Priya Nair"
        userRole="Planner"
        navigation={sampleNavigation}
        selectedKey="home"
        screenKey="shell.layout.title"
        moduleKey="shell.wordmark"
        onOpenLayout={() => undefined}
      >
        <Story />
      </AppShell>
    ),
  ],
};
