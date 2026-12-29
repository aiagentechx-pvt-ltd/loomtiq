import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { loomtiqTheme, solidTones } from '../theme/palette';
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

  it('#2317 TC4 marks a narrow cell-sized meter with its own data-size', () => {
    wrap(
      <StackedMeter
        size="cell-narrow"
        segments={[{ tone: 'teal', label: 'Counted', percent: 40 }]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Counted' })).toHaveAttribute(
      'data-size',
      'cell-narrow',
    );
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

  it('#1367 TC3 draws a large meter and its legend in the solid colours', () => {
    wrap(
      <StackedMeter
        size="large"
        legend
        segments={[
          { tone: 'teal', label: 'Available', percent: 62, value: '62%' },
          { tone: 'neutral', label: 'QC pending', percent: 5, value: '5%' },
        ]}
      />,
    );
    const meter = screen.getByRole('img', { name: 'Available, QC pending' });
    expect(meter).toHaveAttribute('data-size', 'large');
    const [available, pending] = meter.querySelectorAll(':scope > span');
    expect(available).toHaveStyle({ backgroundColor: solidTones.light.teal });
    expect(pending).toHaveStyle({ backgroundColor: loomtiqTheme.light.secondary });
    const [swatch] = screen.getByRole('list').querySelectorAll('.lq-chart-swatch');
    expect(swatch?.getAttribute('style')).toContain('var(--lq-tone-teal-solid)');
  });

  it('#1367 takes shares in tenths that add up to 100', () => {
    wrap(
      <StackedMeter
        segments={[
          { tone: 'teal', label: 'Available', percent: 2.2 },
          { tone: 'amber', label: 'Held', percent: 85.9 },
          { tone: 'rose', label: 'Rejected', percent: 11.9 },
        ]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Available, Held, Rejected' })).toBeVisible();
  });

  it('#1367 TC4 opens a segment from its word in the legend, by mouse and by keyboard', async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    wrap(
      <StackedMeter
        size="large"
        legend
        segments={[
          { tone: 'teal', label: 'Available', percent: 62, value: '62%', onOpen },
          { tone: 'rose', label: 'Rejected', percent: 5, value: '5%' },
        ]}
      />,
    );
    const available = screen.getByRole('button', { name: 'Available 62%' });
    await user.click(available);
    expect(onOpen).toHaveBeenCalledTimes(1);
    available.focus();
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
