import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { KpiTile, KpiTiles } from './kpi-tile';

afterEach(cleanup);

const wrap = (node: React.ReactNode) => render(<UiKitProvider>{node}</UiKitProvider>);

describe('KpiTile', () => {
  it('INV-T10 TC1 is one button named by its label and value, and Enter and click call it once each', async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    wrap(<KpiTile label="Open tasks" value="21" detail="6 urgent" onOpen={onOpen} />);

    const tile = screen.getByRole('button', { name: /Open tasks.*21/ });
    await user.click(tile);
    expect(onOpen).toHaveBeenCalledTimes(1);

    tile.focus();
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('INV-T10 TC1 is one link when it has an href', () => {
    wrap(<KpiTile label="Open tasks" value="21" href="/tasks" />);
    expect(screen.getByRole('link', { name: /Open tasks.*21/ })).toHaveAttribute('href', '/tasks');
  });

  it('INV-T10 TC1 is not focusable without an href or a handler', async () => {
    const user = userEvent.setup();
    wrap(<KpiTile label="Open tasks" value="21" detail="6 urgent" />);

    await user.tab();

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Open tasks')).not.toHaveFocus();
    expect(screen.getByText('6 urgent')).toBeInTheDocument();
  });

  it('draws the tone dot hidden from assistive tech, and none without a tone', () => {
    const { container } = wrap(
      <KpiTiles>
        <KpiTile label="Tone" value="1" tone="teal" />
        <KpiTile label="Plain" value="2" />
      </KpiTiles>,
    );
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
  });
});
