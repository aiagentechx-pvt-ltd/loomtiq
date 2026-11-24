import type { Meta, StoryObj } from '@storybook/react-vite';
import { AccessDenied, NotFound, UnexpectedError } from '../shell/status-pages';

/** The whole-screen states the shell shows in place of a screen. */
const meta = { title: 'StatusPages', component: NotFound } satisfies Meta<typeof NotFound>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Unexpected: Story = {
  args: { onHome: () => undefined },
  render: () => <UnexpectedError code="SHELL-001" onReload={() => {}} />,
};
export const Missing: Story = { args: { onHome: () => undefined } };
export const NoAccess: Story = {
  args: { onHome: () => undefined },
  render: () => <AccessDenied code="AUTH-005" />,
};
