import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { StatusChip } from './controls';
import { InlineAlert, Kbd } from './feedback';

const focusCss = readFileSync(join(__dirname, '../theme/focus.css'), 'utf8');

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

describe('InlineAlert in a narrow place', () => {
  // jsdom has no layout, so these check the rules that let a browser wrap the action.
  const action = { label: 'Open', onClick: () => undefined };

  it('#1955 TC1 puts the action under the text in a narrow place', () => {
    wrap(<InlineAlert tone="warning" title="One pallet is on hold" action={action} />);
    expect(screen.getByRole('status')).toHaveStyle({ flexWrap: 'wrap' });
    expect(screen.getByText('One pallet is on hold').parentElement).toHaveAttribute(
      'style',
      'flex: 1 1 10rem;',
    );
  });

  it('#1955 keeps the dismiss control in its corner', () => {
    wrap(
      <InlineAlert
        tone="warning"
        title="One pallet is on hold"
        action={action}
        onDismiss={() => undefined}
      />,
    );
    expect(screen.getByRole('status')).not.toHaveStyle({ flexWrap: 'wrap' });
  });
});

describe('InlineAlert end', () => {
  it('#721 TC1 draws the end node inside the live region, after the title', () => {
    wrap(
      <InlineAlert
        tone="success"
        title="Gate pass verified"
        end={<StatusChip tone="success">On time</StatusChip>}
      />,
    );
    const region = screen.getByRole('status');
    const chip = within(region).getByText('On time');
    const title = within(region).getByText('Gate pass verified');
    expect(title.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('#721 TC2 puts the action before the end node', () => {
    wrap(
      <InlineAlert
        tone="info"
        title="Backdated entry"
        action={{ label: 'Request', onClick: vi.fn() }}
        end={<StatusChip tone="info">Late</StatusChip>}
        onDismiss={vi.fn()}
      />,
    );
    const action = screen.getByRole('button', { name: 'Request' });
    const chip = screen.getByText('Late');
    const dismiss = screen.getByRole('button', { name: /close/i });
    const group = screen.getByTestId('alert-end-group');
    expect(group).toContainElement(action);
    expect(group).toContainElement(chip);
    expect(group).not.toContainElement(dismiss);
    expect(action.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chip.compareDocumentPosition(dismiss) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('KIT-12b TC3 a status chip at the end of an alert sits in the slot that draws its edge', () => {
    render(
      <UiKitProvider colorScheme="light" density="compact">
        <InlineAlert
          tone="success"
          title="Verified"
          end={<StatusChip tone="success">On time</StatusChip>}
        />
      </UiKitProvider>,
    );
    expect(screen.getByText('On time').matches('.lq-alert-end .lq-status-chip')).toBe(true);
    expect(focusCss).toMatch(
      /\.lq-alert-end \.lq-status-chip\s*\{[^}]*border-color:\s*currentColor/,
    );
  });

  it.each(['light', 'dark'] as const)('#721 TC4 has no axe violations in %s', async (scheme) => {
    const { container } = render(
      <UiKitProvider colorScheme={scheme}>
        <InlineAlert
          tone="success"
          title="Gate pass verified"
          end={<StatusChip tone="success">On time</StatusChip>}
        />
      </UiKitProvider>,
    );
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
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
