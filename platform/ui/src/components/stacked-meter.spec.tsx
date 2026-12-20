import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { loomtiqTheme } from '../theme/palette';
import { StackedMeter } from './stacked-meter';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('StackedMeter', () => {
  it('MRI-K01 TC1 fills each segment to its percent and names every segment', () => {
    wrap(
      <StackedMeter
        segments={[
          { tone: 'indigo', label: 'Allocated', percent: 40 },
          { tone: 'teal', label: 'Available', percent: 35 },
          { tone: 'amber', label: 'Waiting', percent: 15 },
        ]}
      />,
    );

    const meter = screen.getByRole('img', {
      name: 'Allocated, Available, Waiting',
    });
    const fills = meter.querySelectorAll(':scope > span');
    expect(fills).toHaveLength(3);
    expect(fills[0]).toHaveStyle({ width: '40%' });
    expect(fills[1]).toHaveStyle({ width: '35%' });
    expect(fills[2]).toHaveStyle({ width: '15%' });
  });

  it('MRI-K01 TC2 leaves the unused share as empty track and refuses a total over 100', () => {
    wrap(
      <StackedMeter
        segments={[
          { tone: 'teal', label: 'Available', percent: 38 },
          { tone: 'cyan', label: 'Gap', percent: 0 },
        ]}
      />,
    );
    const under = screen.getByRole('img', { name: 'Available, Gap' });
    expect(under.querySelectorAll(':scope > span')).toHaveLength(2);
    expect(under.querySelector(':scope > span')).toHaveStyle({ width: '38%' });

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      wrap(
        <StackedMeter
          segments={[
            { tone: 'indigo', label: 'Allocated', percent: 60 },
            { tone: 'teal', label: 'Available', percent: 50 },
          ]}
        />,
      ),
    ).toThrow(/110/);
    consoleError.mockRestore();
  });

  it('#544 TC3 draws the neutral tone in the secondary text grey', () => {
    wrap(
      <StackedMeter
        segments={[
          { tone: 'neutral', label: 'In QC', percent: 20 },
          { tone: 'teal', label: 'Available', percent: 50 },
        ]}
      />,
    );
    const fills = screen
      .getByRole('img', { name: 'In QC, Available' })
      .querySelectorAll(':scope > span');
    expect(fills[0]).toHaveStyle({ backgroundColor: loomtiqTheme.light.secondary.toLowerCase() });
    expect(fills[1]).toHaveStyle({
      backgroundColor: loomtiqTheme.light.tones.teal.base.toLowerCase(),
    });
  });

  it('#544 TC3 shows a legend with each word and value when asked', () => {
    wrap(
      <StackedMeter
        legend
        segments={[
          { tone: 'teal', label: 'Available', percent: 62, value: '62%' },
          { tone: 'neutral', label: 'Gap', percent: 5, value: '5%' },
        ]}
      />,
    );
    const legend = screen.getByRole('list', { name: 'Legend' });
    expect(legend).toHaveTextContent('Available62%');
    expect(legend).toHaveTextContent('Gap5%');
  });

  it('#819 TC1 marks a cell-sized meter with data-size cell', () => {
    wrap(
      <StackedMeter size="cell" segments={[{ tone: 'teal', label: 'Available', percent: 40 }]} />,
    );
    expect(screen.getByRole('img', { name: 'Available' })).toHaveAttribute('data-size', 'cell');
  });

  it('#819 TC2 leaves the default meter without a size attribute', () => {
    wrap(<StackedMeter segments={[{ tone: 'teal', label: 'Available', percent: 40 }]} />);
    expect(screen.getByRole('img', { name: 'Available' })).not.toHaveAttribute('data-size');
  });

  it('#819 TC3 a cell-sized meter still refuses a total over 100 and still lists every segment in its name', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      wrap(
        <StackedMeter
          size="cell"
          segments={[
            { tone: 'indigo', label: 'Allocated', percent: 70 },
            { tone: 'teal', label: 'Available', percent: 40 },
          ]}
        />,
      ),
    ).toThrow(/110/);
    consoleError.mockRestore();

    wrap(
      <StackedMeter
        size="cell"
        segments={[
          { tone: 'indigo', label: 'Allocated', percent: 30 },
          { tone: 'teal', label: 'Available', percent: 40 },
        ]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Allocated, Available' })).toBeInTheDocument();
  });
});
