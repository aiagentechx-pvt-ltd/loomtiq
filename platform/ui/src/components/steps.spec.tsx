import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { Steps } from './steps';

afterEach(cleanup);

const receivingSteps = [
  { key: 'gate', label: 'Gate in', state: 'done' },
  { key: 'scan', label: 'Unload and scan', state: 'current' },
  { key: 'putaway', label: 'Putaway', state: 'waiting' },
] as const;

const draw = (scheme: 'light' | 'dark' = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <Steps steps={receivingSteps} />
    </UiKitProvider>,
  );

describe('Steps', () => {
  it('#85 TC1 shows every label and marks only the current one', () => {
    draw();

    expect(screen.getByText('Gate in')).toBeVisible();
    expect(screen.getByText('Putaway')).toBeVisible();
    expect(screen.getByText('Unload and scan')).toHaveAttribute('aria-current', 'step');
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
  });

  it('#85 TC2 says Done, Current or Waiting in words', () => {
    draw();

    expect(screen.getByText('Done')).toBeVisible();
    expect(screen.getByText('Current')).toBeVisible();
    expect(screen.getByText('Waiting')).toBeVisible();
  });

  it('KIT-T05 TC1 is one list of three items with the labels in order', () => {
    draw();

    const items = within(screen.getByRole('list')).getAllByRole('listitem');

    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Gate in'),
      expect.stringContaining('Unload and scan'),
      expect.stringContaining('Putaway'),
    ]);
  });

  it('KIT-T05 TC2 hides the markers and holds no image, and the done item says Done', () => {
    draw();

    const [done] = screen.getAllByRole('listitem');

    expect(screen.getByRole('list').querySelector('[role="img"]')).toBeNull();
    expect(screen.getByRole('list').querySelectorAll('[aria-hidden="true"]')).toHaveLength(4);
    expect(done).toHaveTextContent('Gate in');
    expect(done).toHaveTextContent('Done');
  });

  it('#552 TC2 keeps state words and aria-current on the pill look', () => {
    render(
      <UiKitProvider>
        <Steps look="pills" steps={receivingSteps} />
      </UiKitProvider>,
    );

    expect(screen.getByText('Done')).toHaveClass('lq-sr-only');
    expect(screen.getByText('Current')).toHaveClass('lq-sr-only');
    expect(screen.getByText('Waiting')).toHaveClass('lq-sr-only');
    expect(screen.getByText('Unload and scan')).toHaveAttribute('aria-current', 'step');
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
  });

  it.each(['light', 'dark'] as const)('#85 TC3 has no axe violations in %s', async (scheme) => {
    const { container } = draw(scheme);

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations).toEqual([]);
  });

  it('#552 pill done tick is hidden from screen readers', () => {
    render(
      <UiKitProvider>
        <Steps look="pills" steps={receivingSteps} />
      </UiKitProvider>,
    );

    const doneLabel = screen.getByText('Gate in');
    expect(doneLabel.closest('li')?.querySelector('svg')).toHaveAttribute('aria-hidden');
  });

  it.each(['light', 'dark'] as const)(
    '#552 pill look has no axe violations in %s',
    async (scheme) => {
      const { container } = render(
        <UiKitProvider colorScheme={scheme}>
          <Steps look="pills" steps={receivingSteps} />
        </UiKitProvider>,
      );

      const results = await axe.run(container, { resultTypes: ['violations'] });

      expect(results.violations).toEqual([]);
    },
  );
});
