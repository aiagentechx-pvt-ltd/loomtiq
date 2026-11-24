import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { StatusChip } from './controls';
import { InlineAlert, Kbd } from './feedback';

afterEach(cleanup);

const wrap = (node: React.ReactNode) => render(<UiKitProvider>{node}</UiKitProvider>);

describe('InlineAlert', () => {
  it('announces a problem at once and the other tones politely', () => {
    wrap(
      <>
        <InlineAlert tone="error" title="Three lines have no rate" />
        <InlineAlert tone="success" title="Period reopened" />
      </>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Three lines have no rate');
    expect(screen.getByRole('status')).toHaveTextContent('Period reopened');
  });

  it('stays without a dismiss control unless one is asked for', () => {
    const onDismiss = vi.fn();
    const { rerender } = wrap(<InlineAlert tone="warning" title="Connection lost" />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(
      <UiKitProvider>
        <InlineAlert tone="warning" title="Connection lost" onDismiss={onDismiss} />
      </UiKitProvider>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('runs its action', () => {
    const onClick = vi.fn();
    wrap(
      <InlineAlert
        tone="info"
        title="Backdated entry"
        description="Needs approval before saving."
        action={{ label: 'Request', onClick }}
      />,
    );
    expect(screen.getByText('Needs approval before saving.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Request' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe('Kbd', () => {
  it('renders a key cap', () => {
    wrap(<Kbd>Ctrl K</Kbd>);
    expect(screen.getByText('Ctrl K').tagName).toBe('KBD');
  });
});

describe('StatusChip', () => {
  it('keeps its word and draws the dot only when asked, hidden from assistive tech', () => {
    const { container } = wrap(
      <>
        <StatusChip tone="success">Active</StatusChip>
        <StatusChip tone="warning" dot="orange">
          Sent back
        </StatusChip>
        <StatusChip tone="primary" dot>
          Posted
        </StatusChip>
      </>,
    );
    const dots = container.querySelectorAll('[aria-hidden="true"]');
    expect(dots).toHaveLength(2);
    expect((dots[0] as HTMLElement).style.background).toBe('rgb(248, 162, 105)');
    expect((dots[1] as HTMLElement).style.background).toBe('rgb(53, 179, 199)');
    expect(screen.getByText('Posted')).toBeInTheDocument();
  });
});
