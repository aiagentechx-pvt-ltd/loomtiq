import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ChartLegend } from './chart-legend';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('ChartLegend', () => {
  it('#544 TC3 shows each word with its value and draws a series marker or a tone square', () => {
    wrap(
      <ChartLegend
        items={[
          { label: 'Available', value: '62%', swatch: { tone: 'teal' } },
          { label: 'In QC', value: '5.4%', swatch: { tone: 'neutral' } },
          { label: 'Week 1', swatch: { series: 2 } },
        ]}
      />,
    );

    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Available62%');
    expect(items[1]).toHaveTextContent('In QC5.4%');
    expect(items[2]).toHaveTextContent('Week 1');
    expect(items[0]?.querySelector('.lq-chart-swatch')?.getAttribute('style')).toContain(
      'var(--lq-tone-teal)',
    );
    expect(items[1]?.querySelector('.lq-chart-swatch')?.getAttribute('style')).toContain(
      'var(--lq-text-secondary)',
    );
    const marker = items[2]?.querySelector('svg');
    expect(marker).toHaveAttribute('aria-hidden', 'true');
    expect(marker?.getAttribute('style')).toContain('var(--lq-chart-series-3)');
  });

  it('#544 TC3 refuses a series the chart tokens do not define', () => {
    expect(() =>
      wrap(<ChartLegend items={[{ label: 'Seventh', swatch: { series: 6 } }]} />),
    ).toThrow(/series 6/);
  });

  it('KIT-11 TC4 draws a swatch with a fill in the tile fill and edge of its tone', () => {
    wrap(<ChartLegend items={[{ label: 'Empty', swatch: { tone: 'blue', fill: 'soft' } }]} />);
    const style = screen
      .getByRole('listitem')
      .querySelector('.lq-chart-swatch')
      ?.getAttribute('style');
    expect(style).toContain('background: var(--lq-tone-blue-soft)');
    expect(style).toContain('var(--lq-tone-blue-strong)');
  });
});
