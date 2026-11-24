import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { EmptyState } from './states';

afterEach(cleanup);

describe('EmptyState', () => {
  const wrap = (node: React.ReactNode) => render(<UiKitProvider>{node}</UiKitProvider>);

  it.each(['nothing-yet', 'no-match', 'all-done', 'first-time'] as const)(
    'draws the %s drawing above the title',
    (kind) => {
      const { container } = wrap(<EmptyState kind={kind} titleKey="list.empty.title" />);
      expect(container.querySelector('.lq-empty')?.getAttribute('data-kind')).toBe(kind);
      expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    },
  );

  it('shows the title alone when compact', () => {
    const { container } = wrap(
      <EmptyState kind="nothing-yet" titleKey="list.empty.title" compact />,
    );
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('.lq-empty-title')).not.toBeNull();
  });

  it('makes a first-time action primary', () => {
    wrap(
      <EmptyState kind="first-time" titleKey="list.empty.title" actionKey="list.clearFilters" />,
    );
    expect(screen.getByRole('button').className).toMatch(/btn-primary/);
  });

  it.each(['nothing-yet', 'no-match', 'all-done'] as const)(
    'never makes a %s action a primary',
    (kind) => {
      wrap(<EmptyState kind={kind} titleKey="list.empty.title" actionKey="list.clearFilters" />);
      expect(screen.getByRole('button').className).not.toMatch(/btn-primary/);
    },
  );
});
