import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ProcessLane, type ProcessLaneStep } from './process-lane';

afterEach(cleanup);

const supplierLane: readonly ProcessLaneStep[] = [
  {
    key: 'accept',
    label: 'Accept PO',
    description: 'Revisions block dispatch until answered',
    href: '/supplier/accept',
  },
  {
    key: 'pack',
    label: 'Packing list & labels',
    description: 'Manual or Excel, barcode + RFID labels',
    href: '/supplier/packing',
  },
  {
    key: 'load',
    label: 'Load vehicle',
    description: 'Scan-to-load, seal, photos, weight',
  },
];

const draw = (
  steps: readonly ProcessLaneStep[] = supplierLane,
  scheme: 'light' | 'dark' = 'light',
) =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <ProcessLane steps={steps} />
    </UiKitProvider>,
  );

describe('ProcessLane', () => {
  it('#552 TC1 links steps that have href and reads them in order', () => {
    draw();

    const lane = screen.getByRole('list');
    const laneText = lane.textContent ?? '';
    for (const label of ['Accept PO', 'Packing list & labels', 'Load vehicle']) {
      expect(laneText).toContain(label);
    }
    expect(laneText.indexOf('Accept PO')).toBeLessThan(laneText.indexOf('Packing list & labels'));
    expect(laneText.indexOf('Packing list & labels')).toBeLessThan(
      laneText.indexOf('Load vehicle'),
    );

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href', '/supplier/accept');
    expect(links[1]).toHaveAttribute('href', '/supplier/packing');
    expect(screen.getByText('Scan-to-load, seal, photos, weight')).toBeVisible();
  });

  it('#552 ProcessLane keeps arrows out of step flex items so boxes stay equal width', () => {
    draw();

    const stepBoxes = [
      screen.getByRole('link', { name: /Accept PO/ }),
      screen.getByRole('link', { name: /Packing list/ }),
      screen.getByText('Load vehicle').closest('span'),
    ];
    for (const box of stepBoxes) {
      expect(box).not.toBeNull();
      expect(box?.textContent).not.toContain('→');
    }
  });

  it('marks arrows as decorative only', () => {
    draw();

    const arrows = screen.getAllByText('→', { exact: true });
    expect(arrows).toHaveLength(2);
    for (const arrow of arrows) {
      expect(arrow).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it.each(['light', 'dark'] as const)('has no axe violations in %s', async (scheme) => {
    const { container } = draw(supplierLane, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
