import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../../provider/ui-provider';
import { PeriodsBody, type PeriodRow } from './periods';

afterEach(cleanup);

function draw(periods: readonly PeriodRow[] | undefined, currentId?: string) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <PeriodsBody periods={periods} currentId={currentId ?? null} />
    </UiKitProvider>,
  );
}

describe('PeriodsBody', () => {
  it('lists each period with its state and marks the current one', () => {
    draw(
      [
        { id: 'p1', label: 'Apr 2026', status: 'closed' },
        { id: 'p2', label: 'May 2026', status: 'soft_closed' },
        { id: 'p3', label: 'Jun 2026', status: 'open' },
      ],
      'p3',
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Apr 2026 Closed',
      'May 2026 Soft closed',
      'Jun 2026 OpenCurrent',
    ]);
    expect(rows[2]?.getAttribute('aria-current')).toBe('date');
    expect(rows[0]?.hasAttribute('aria-current')).toBe(false);
  });

  it('says No periods when the year has none', () => {
    draw([]);
    expect(screen.getByText('No periods')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows a skeleton while reading', () => {
    const { container } = draw(undefined);
    expect(container.querySelector('.lq-home-rows')).toBeNull();
    expect(container.querySelector('.ant-skeleton')).not.toBeNull();
  });
});
