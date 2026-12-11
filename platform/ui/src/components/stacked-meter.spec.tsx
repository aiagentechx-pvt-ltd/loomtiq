import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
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
});
