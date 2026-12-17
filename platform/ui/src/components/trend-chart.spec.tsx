import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { TrendChart } from './trend-chart';
import type { TrendSeries } from './trend-chart-data';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

const weeks = ['W36', 'W37', 'W38'];

function seriesNamed(count: number): TrendSeries[] {
  return Array.from({ length: count }, (_, index) => ({
    label: `Line ${index + 1}`,
    values: ['1.5', '2', '3'].map((value) => `${index + 1}${value}`),
  }));
}

describe('TrendChart', () => {
  it('#544 TC2 draws a line per series with its markers and a dashed target line', () => {
    const { container } = wrap(
      <TrendChart
        name="Dock-to-stock by week"
        kind="line"
        categories={weeks}
        series={[{ label: 'Median hours', values: ['42.0', '37.9', '31.5'] }]}
        target={{ label: 'Target 24 h', value: '24' }}
        width={560}
      />,
    );

    expect(container.querySelectorAll('svg path[d]').length).toBeGreaterThanOrEqual(4);
    expect(container.querySelector('.lq-trend-target')).toHaveAttribute('stroke-dasharray', '5 4');
    expect(container.querySelector('.lq-trend-target-label')).toHaveTextContent('Target 24 h');
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('#544 TC2 gives screen readers a table with every value and the target, unrounded', () => {
    wrap(
      <TrendChart
        name="Dock-to-stock by week"
        kind="line"
        categories={weeks}
        series={[{ label: 'Median hours', values: ['42.0', '37.9', '31.50'] }]}
        target={{ label: 'Target 24 h', value: '24' }}
        width={560}
      />,
    );

    const table = screen.getByRole('table', { name: 'Dock-to-stock by week' });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(within(table).getByRole('rowheader', { name: 'W38' })).toBeInTheDocument();
    for (const value of ['42.0', '37.9', '31.50']) {
      expect(within(table).getByRole('cell', { name: value })).toBeInTheDocument();
    }
    const targetRow = within(table).getByRole('rowheader', { name: 'Target 24 h' });
    expect(targetRow.closest('tr')).toHaveTextContent('24');
  });

  it('#544 TC2 draws grouped columns, one rectangle for each value, with a legend', () => {
    const { container } = wrap(
      <TrendChart
        name="Receipts"
        kind="columns"
        categories={weeks}
        series={seriesNamed(2)}
        width={560}
      />,
    );

    expect(container.querySelectorAll('rect')).toHaveLength(6);
    expect(screen.getByRole('list', { name: 'Legend' })).toHaveTextContent('Line 1Line 2');
  });

  it('#544 TC2 keeps six series at most and adds the rest together as Other', () => {
    wrap(
      <TrendChart name="Many" kind="line" categories={weeks} series={seriesNamed(8)} width={560} />,
    );

    const table = screen.getByRole('table', { name: 'Many' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual([
      'Category',
      'Line 1',
      'Line 2',
      'Line 3',
      'Line 4',
      'Line 5',
      'Other',
    ]);
    // Lines 6, 7 and 8 at W36 are 61.5, 71.5 and 81.5, which add up exactly.
    expect(within(table).getByRole('cell', { name: '214.5' })).toBeInTheDocument();
  });

  it('#544 TC2 refuses a series with the wrong number of values', () => {
    expect(() =>
      wrap(
        <TrendChart
          name="Short"
          kind="line"
          categories={weeks}
          series={[{ label: 'Short line', values: ['1', '2'] }]}
          width={560}
        />,
      ),
    ).toThrow(/Short line.*2 values for 3 categories/);
  });
});
