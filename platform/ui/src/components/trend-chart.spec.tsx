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

  describe('where a value is missing', () => {
    const twelveWeeks = Array.from({ length: 12 }, (_, week) => `W${week + 1}`);
    const fifthMissing = twelveWeeks.map((_, week) => (week === 4 ? null : String(week + 20)));
    const drawingOf = (kind: 'line' | 'columns', values: TrendSeries['values']) =>
      wrap(
        <TrendChart
          name="Dock-to-stock"
          kind={kind}
          categories={twelveWeeks}
          series={[{ label: 'Median hours', values }]}
          width={560}
        />,
      ).container;
    /** The hover texts of what is drawn: one for each marker or column. */
    const marksOf = (container: HTMLElement) =>
      [...container.querySelectorAll('svg title')].map((title) => title.textContent);
    const linePartsOf = (container: HTMLElement) =>
      container.querySelector('.visx-linepath')?.getAttribute('d')?.match(/M/g) ?? [];

    it('#1286 TC1 breaks the line in two parts and draws no marker', () => {
      const container = drawingOf('line', fifthMissing);

      expect(linePartsOf(container)).toHaveLength(2);
      const marks = marksOf(container);
      expect(marks).toHaveLength(11);
      expect(marks.filter((mark) => mark?.startsWith('W5 '))).toEqual([]);
    });

    it('#1286 TC1 draws one unbroken line when only the first and last are missing', () => {
      const container = drawingOf(
        'line',
        twelveWeeks.map((_, week) => (week === 0 || week === 11 ? null : '20')),
      );

      expect(linePartsOf(container)).toHaveLength(1);
      expect(marksOf(container)).toHaveLength(10);
    });

    it('#1286 TC2 says so in the text table', () => {
      drawingOf('line', fifthMissing);

      const table = screen.getByRole('table', { name: 'Dock-to-stock' });
      const [, ...rows] = within(table).getAllByRole('row');
      expect(rows).toHaveLength(12);
      expect(rows[4]).toHaveTextContent('W5No value');
      expect(within(table).getAllByRole('cell', { name: 'No value' })).toHaveLength(1);
    });

    it('#1286 TC3 leaves the column out and keeps the others in their place', () => {
      const placesOf = (values: TrendSeries['values']) => {
        const container = drawingOf('columns', values);
        return [...container.querySelectorAll('rect')].map((column) => column.getAttribute('x'));
      };
      const everyPlace = placesOf(twelveWeeks.map((_, week) => String(week + 20)));

      expect(placesOf(fifthMissing)).toEqual(everyPlace.filter((_, week) => week !== 4));
    });

    it.each(['line', 'columns'] as const)(
      '#1286 TC4 draws only the axes when no value exists, as %s',
      (kind) => {
        const container = drawingOf(
          kind,
          twelveWeeks.map(() => null),
        );

        expect(container.querySelector('.visx-axis-bottom')).toHaveTextContent('W1');
        expect(marksOf(container)).toEqual([]);
        expect(linePartsOf(container)).toEqual([]);
      },
    );

    it('#1286 TC2 is left out of the sum in Other, which has no value when none of its series has one', () => {
      const rest = [
        { label: 'Line 6', values: ['1.5', null, null] },
        { label: 'Line 7', values: ['2', '3', null] },
      ];
      wrap(
        <TrendChart
          name="Many"
          kind="line"
          categories={weeks}
          series={[...seriesNamed(5), ...rest]}
          width={560}
        />,
      );

      const rows = within(screen.getByRole('table', { name: 'Many' })).getAllByRole('row');
      const other = rows
        .slice(1)
        .map((row) => within(row).getAllByRole('cell').at(-1)?.textContent);
      expect(other).toEqual(['3.5', '3', 'No value']);
    });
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

  it.each([
    ['its last value', ['42.0', '37.9', '31.5'], ['31.5']],
    ['the last value there is', ['42.0', '37.9', null], ['37.9']],
    ['nothing for a series without values', [null, null, null], []],
  ])('#1367 TC5 writes %s at the point', (_, values, written) => {
    const { container } = wrap(
      <TrendChart
        name="Dock-to-stock by week"
        kind="line"
        lastValue="labelled"
        categories={weeks}
        series={[{ label: 'Median hours', values }]}
        width={560}
      />,
    );
    const texts = [...container.querySelectorAll('.lq-trend-last-value')];
    expect(texts.map((text) => text.textContent)).toEqual(written);
  });

  it.each([
    ['below its point', undefined],
    [
      'above its point when the label of the target is just below',
      { label: 'Target', value: '24' },
    ],
  ])('#1367 TC5 writes the last value %s', (place, target) => {
    const { container } = wrap(
      <TrendChart
        name="Dock-to-stock by week"
        kind="line"
        lastValue="labelled"
        categories={weeks}
        series={[{ label: 'Median hours', values: ['42.0', '37.9', '31.5'] }]}
        target={target}
        width={560}
      />,
    );
    // The scale runs from 0 to 45 over 172 pixels, so 31.5 is drawn 52 pixels from the top.
    const textY = Number(container.querySelector('.lq-trend-last-value')?.getAttribute('y'));
    expect(textY > 52).toBe(place === 'below its point');
  });

  it.each([
    ['on the target', ['42.0', '37.9', '24.0']],
    ['just above the target', ['42.0', '37.9', '25.0']],
    ['a little above the target', ['42.0', '37.9', '26.0']],
    ['well above the target', ['42.0', '37.9', '31.5']],
    ['on the target at the top of the scale', ['18.0', '21.0', '24.0']],
    ['above the target at the top of the scale', ['18.0', '21.0', '25.0']],
  ])('#1367 TC5 keeps a last value %s apart from the label of the target', (_, values) => {
    const { container } = wrap(
      <TrendChart
        name="Dock-to-stock by week"
        kind="line"
        lastValue="labelled"
        categories={weeks}
        series={[{ label: 'Median hours', values }]}
        target={{ label: 'Target', value: '24' }}
        width={560}
      />,
    );
    const heightOf = (selector: string) =>
      Number(container.querySelector(selector)?.getAttribute('y'));
    const valueY = heightOf('.lq-trend-last-value');
    const lineHeight = 15;
    expect(Math.abs(valueY - heightOf('.lq-trend-target-label'))).toBeGreaterThanOrEqual(
      lineHeight,
    );
    expect(valueY).toBeGreaterThanOrEqual(0);
  });

  it('#2462 TC1 keeps the label of the highest target inside the drawing', () => {
    const { container } = wrap(
      <TrendChart
        name="Points by week"
        kind="line"
        categories={weeks}
        series={[{ label: 'Points', values: ['14.1', '13.4', '12.6'] }]}
        target={{ label: 'Limit 20', value: '20' }}
        width={560}
      />,
    );
    const label = container.querySelector('.lq-trend-target-label');
    const [, top] =
      /translate\(\d+, (\d+)\)/.exec(
        label?.closest('[transform]')?.getAttribute('transform') ?? '',
      ) ?? [];
    const textHeight = 12;
    expect(Number(top) + Number(label?.getAttribute('y'))).toBeGreaterThanOrEqual(textHeight);
  });

  it('#1367 TC5 writes no last value unless it is asked for', () => {
    const { container } = wrap(
      <TrendChart name="By week" kind="line" categories={weeks} series={seriesNamed(1)} />,
    );
    expect(container.querySelector('.lq-trend-last-value')).toBeNull();
  });
});
