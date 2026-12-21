import type { Meta, StoryObj } from '@storybook/react-vite';
import { ConfigProvider, theme } from 'antd';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '../components/controls';
import { useUiKit } from '../provider/use-ui';
import { tonalButtonFills } from '../theme/palette-fills';

const meta = { title: 'Button', component: Button } satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

function FocusTonalButton() {
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    wrapRef.current?.querySelector('button')?.focus();
  }, []);
  return (
    <div ref={wrapRef}>
      <Button kind="tonal">{'Mark loaded'}</Button>
    </div>
  );
}

// A story cannot hold a pointer state, so these rows draw the rest fill with the hover or pressed
// fill the kit paints in that state.
function FillAs({ fill }: { fill: string }) {
  return (
    <ConfigProvider theme={{ token: { colorPrimaryBg: fill } }}>
      <Button kind="tonal">{'Mark loaded'}</Button>
    </ConfigProvider>
  );
}

function TonalStatesBoard() {
  const { token } = theme.useToken();
  const fills = tonalButtonFills[useUiKit().colorScheme];
  const row = (name: string, node: ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
      <span style={{ width: 72, fontSize: 12, color: token.colorTextSecondary }}>{name}</span>
      {node}
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {row('Rest', <Button kind="tonal">{'Mark loaded'}</Button>)}
      {row('Hover', <FillAs fill={fills.hover} />)}
      {row('Pressed', <FillAs fill={fills.pressed} />)}
      {row(
        'Disabled',
        <Button kind="tonal" disabled>
          {'Mark loaded'}
        </Button>,
      )}
      {row('Focus', <FocusTonalButton />)}
    </div>
  );
}

export const TonalStates: Story = {
  args: { children: 'Mark loaded', kind: 'tonal' },
  render: () => <TonalStatesBoard />,
};
