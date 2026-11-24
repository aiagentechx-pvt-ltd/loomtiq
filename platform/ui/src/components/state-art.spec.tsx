import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { StateArt, type StateArtKind } from './state-art';
import { ErrorState, NoAccessState } from './states';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const wrap = (node: React.ReactNode) => render(<UiKitProvider>{node}</UiKitProvider>);

const kinds: StateArtKind[] = [
  'did-not-load',
  'connection-lost',
  'no-access',
  'first-time',
  'nothing-yet',
  'no-match',
  'all-done',
];

describe('StateArt', () => {
  it.each(kinds)('draws %s as decoration, from theme variables only', (kind) => {
    const { container } = wrap(<StateArt kind={kind} />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(svg?.outerHTML).toContain('var(--lq-');
  });

  it('is 120 by 96 in a block and 200 by 160 on a page', () => {
    const { container, rerender } = wrap(<StateArt kind="no-access" />);
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('120');
    rerender(
      <UiKitProvider>
        <StateArt kind="no-access" size="page" />
      </UiKitProvider>,
    );
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('200');
    expect(svg?.getAttribute('height')).toBe('160');
  });
});

describe('ErrorState', () => {
  it('shows Did not load with its reason and Try again', () => {
    const onRetry = vi.fn();
    wrap(<ErrorState titleVars={{ Entity: 'Companies' }} onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Did not load');
    expect(
      screen.getByText(
        'Companies could not be loaded. Check the connection and try again. Nothing was changed.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows Connection lost while the browser is offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    wrap(<ErrorState titleVars={{ Entity: 'Companies' }} onRetry={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Connection lost');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('NoAccessState', () => {
  it('shows the drawing with the message as an alert', () => {
    const { container } = wrap(<NoAccessState message="You do not have access to tickets." />);
    expect(screen.getByRole('alert')).toHaveTextContent('No access');
    expect(screen.getByText('You do not have access to tickets.')).toBeTruthy();
    expect(container.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  });

  it('draws the full-page size when it replaces the screen', () => {
    const { container } = wrap(<NoAccessState size="page" message="You do not have access." />);
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('200');
    expect(container.querySelector('svg')?.outerHTML).toContain('var(--lq-canvas)');
  });
});
