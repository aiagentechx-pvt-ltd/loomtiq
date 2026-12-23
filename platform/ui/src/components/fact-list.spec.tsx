import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { StatusChip } from './controls';
import { FactList, type FactListEntry } from './fact-list';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (node: React.ReactNode, scheme: 'light' | 'dark' = 'light') =>
  render(<UiKitProvider colorScheme={scheme}>{node}</UiKitProvider>);

describe('FactList', () => {
  it('#250 TC1 shows three terms and definitions in order', () => {
    wrap(
      <FactList
        entries={[
          { key: 'item', label: 'Item', value: 'TW-2/1-140 Navy' },
          { key: 'lot', label: 'Lot · grade', value: 'L-2291 · A' },
          { key: 'bin', label: 'Bin', value: 'F-B07-03' },
        ]}
      />,
    );

    const terms = screen.getAllByRole('term');
    const definitions = screen.getAllByRole('definition');
    expect(terms.map((term) => term.textContent)).toEqual(['Item', 'Lot · grade', 'Bin']);
    expect(definitions.map((definition) => definition.textContent)).toEqual([
      'TW-2/1-140 Navy',
      'L-2291 · A',
      'F-B07-03',
    ]);
  });

  it('#250 TC2 skips false and null items so five inputs yield three terms', () => {
    wrap(
      <FactList
        entries={[
          { key: 'item', label: 'Item', value: 'TW-2/1-140 Navy' },
          false,
          null,
          { key: 'lot', label: 'Lot · grade', value: 'L-2291 · A' },
          { key: 'bin', label: 'Bin', value: 'F-B07-03' },
        ]}
      />,
    );

    expect(screen.getAllByRole('term')).toHaveLength(3);
    expect(screen.getByText('Item')).toBeVisible();
    expect(screen.getByText('Lot · grade')).toBeVisible();
    expect(screen.getByText('Bin')).toBeVisible();
  });

  it('#250 TC3 shows Not set for missing and blank values, and keeps 0', () => {
    wrap(
      <FactList
        entries={[
          { key: 'missing', label: 'Missing', value: null },
          { key: 'unset', label: 'Unset', value: undefined },
          { key: 'empty', label: 'Empty', value: '' },
          { key: 'spaces', label: 'Spaces', value: '  ' },
          { key: 'zero', label: 'Zero', value: '0' },
        ]}
      />,
    );

    const definitions = screen.getAllByRole('definition');
    expect(definitions.map((definition) => definition.textContent)).toEqual([
      'Not set',
      'Not set',
      'Not set',
      'Not set',
      '0',
    ]);
  });

  it('#250 TC4 shows an element value such as a StatusChip word', () => {
    wrap(
      <FactList
        entries={[
          {
            key: 'status',
            label: 'Status',
            value: <StatusChip tone="success">Allocated</StatusChip>,
          },
        ]}
      />,
    );

    expect(within(screen.getByRole('definition')).getByText('Allocated')).toBeVisible();
  });

  it('#250 TC5 lets a wide pair span the row and leaves a plain pair alone', () => {
    const { container } = wrap(
      <FactList
        entries={[
          { key: 'item', label: 'Item', value: 'TW-2/1-140 Navy' },
          { key: 'held', label: 'Held for', value: 'CO-8812 · BPO-3391', wide: true },
        ]}
      />,
    );

    const pairs = container.querySelectorAll('dl > div');
    expect(pairs).toHaveLength(2);
    expect((pairs[0] as HTMLElement).style.gridColumn).toBe('');
    expect((pairs[1] as HTMLElement).style.gridColumn).toBe('1 / -1');
  });

  it('#461 KIT TC1 sets a small bold label in capitals over a bold value', () => {
    wrap(<FactList entries={[{ key: 'vehicle', label: 'Vehicle', value: 'TRK-7781' }]} />);

    expect(screen.getByText('Vehicle')).toHaveStyle({
      fontSize: '12px',
      textTransform: 'uppercase',
    });
    expect(screen.getByText('Vehicle').style.fontWeight).toBe('var(--lq-font-weight-heading)');
    expect(screen.getByText('TRK-7781').style.fontWeight).toBe('var(--lq-font-weight-emphasis)');
  });

  it('#461 KIT TC4 keeps Not set light, so a missing fact does not read as a value', () => {
    wrap(<FactList entries={[{ key: 'seal', label: 'Seal', value: null }]} />);

    expect(screen.getByText('Not set').style.fontWeight).toBe('normal');
  });

  it.each(['light', 'dark'] as const)(
    '#250 TC6 has no axe violations in %s with Not set, an element and a wide entry',
    async (scheme) => {
      const entries: FactListEntry[] = [
        { key: 'missing', label: 'Missing', value: null },
        {
          key: 'status',
          label: 'Status',
          value: <StatusChip tone="success">Allocated</StatusChip>,
        },
        { key: 'held', label: 'Held for', value: 'CO-8812 · BPO-3391', wide: true },
      ];
      const { container } = wrap(<FactList entries={entries} />, scheme);

      const results = await axe.run(container, { resultTypes: ['violations'] });

      expect(results.violations).toEqual([]);
    },
  );
});
