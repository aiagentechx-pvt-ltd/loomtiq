import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Board, BoardCard, BoardColumn } from './board';
import { Button, StatusChip } from './controls';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (node: React.ReactNode, colorScheme: 'light' | 'dark' = 'light') =>
  render(<UiKitProvider colorScheme={colorScheme}>{node}</UiKitProvider>);

const sampleLines = [
  { text: 'Characteristic A · Lot L-2291 · 6 units' },
  { text: 'Meridian Stores · place INS-P1', muted: true },
];

describe('Board', () => {
  it('#807 TC1 names a column by its title and count, with the count inside the heading', () => {
    wrap(
      <Board>
        <BoardColumn title={'Open'} count={4} />
      </Board>,
    );

    const region = screen.getByRole('region', { name: 'Open 4' });
    const heading = within(region).getByRole('heading', { level: 3 });
    expect(within(heading).getByText('4')).toBeTruthy();
  });

  it('#807 TC2 shows no count chip while the count is unknown', () => {
    wrap(<BoardColumn title={'Open'} count={null} />);

    const region = screen.getByRole('region', { name: 'Open' });
    expect(within(region).getByRole('heading', { level: 3 }).textContent).toBe('Open');
  });

  it('#807 TC3 is an article whose title button opens the record once', () => {
    const onOpen = vi.fn();
    wrap(<BoardCard title={'INS-4-0977'} onOpen={onOpen} lines={sampleLines} />);

    const card = screen.getByRole('article');
    expect(within(card).queryByRole('heading')).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'INS-4-0977' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('#807 TC4 shows the lines in order and marks the muted ones', () => {
    wrap(<BoardCard title={'INS-4-0977'} onOpen={vi.fn()} lines={sampleLines} />);

    const card = screen.getByRole('article');
    const lines = [...card.querySelectorAll('.lq-kanban-line')];
    expect(lines.map((line) => line.textContent)).toEqual([
      'Characteristic A · Lot L-2291 · 6 units',
      'Meridian Stores · place INS-P1',
    ]);
    expect(lines.map((line) => line.classList.contains('lq-kanban-line-muted'))).toEqual([
      false,
      true,
    ]);
  });

  it('#807 TC5 refuses more than one primary action', () => {
    expect(() =>
      wrap(
        <BoardCard
          title={'Lot L-2292'}
          onOpen={vi.fn()}
          lines={sampleLines}
          actions={
            <>
              <Button primary>{'Decide'}</Button>
              <Button primary>{'Start'}</Button>
            </>
          }
        />,
      ),
    ).toThrow('BoardCard allows at most one primary action');
  });

  it.each(['light', 'dark'] as const)('#807 TC6 has no axe violations in %s', async (scheme) => {
    const { container } = wrap(
      <Board>
        <BoardColumn title={'Ready to inspect'} count={1}>
          <BoardCard
            title={'INS-4-0977'}
            onOpen={vi.fn()}
            flags={<StatusChip tone="error">{'Overdue 6 h'}</StatusChip>}
            lines={sampleLines}
            actions={<Button primary>{'Start'}</Button>}
          />
        </BoardColumn>
      </Board>,
      scheme,
    );
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
