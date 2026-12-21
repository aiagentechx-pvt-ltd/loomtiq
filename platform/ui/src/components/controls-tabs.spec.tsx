import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { Tabs } from './controls';

afterEach(cleanup);

const items = [
  { key: 'a', label: 'Alpha' },
  { key: 'b', label: 'Beta' },
];

const drawTabs = (label: string, scheme: 'light' | 'dark' = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <Tabs aria-label={label} active="a" items={items} onChange={() => undefined} />
    </UiKitProvider>,
  );

describe('kit tabs', () => {
  it.each(['light', 'dark'] as const)('KIT-TABS TC1 names the tablist in %s', (scheme) => {
    drawTabs('View', scheme);
    expect(screen.getByRole('tablist', { name: 'View' })).toContainElement(
      screen.getByRole('tab', { name: 'Alpha' }),
    );
  });

  it('KIT-TABS TC2 keeps the label off the role-less root', () => {
    const { container } = drawTabs('View');
    const labelled = container.querySelectorAll('[aria-label="View"]');
    expect(labelled).toHaveLength(1);
    expect(labelled[0]).toHaveAttribute('role', 'tablist');
  });

  it('KIT-TABS TC3 renames the tablist when the label changes', () => {
    const { rerender } = drawTabs('View');
    rerender(
      <UiKitProvider colorScheme="light">
        <Tabs aria-label="Status" active="a" items={items} onChange={() => undefined} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('tablist', { name: 'Status' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'View' })).toBeNull();
  });

  it.each(['light', 'dark'] as const)(
    'KIT-TABS TC4 has no axe violations in %s',
    async (scheme) => {
      const { container } = drawTabs('View', scheme);
      const results = await axe.run(container, { resultTypes: ['violations', 'incomplete'] });
      expect(results.violations).toEqual([]);
      // The old label sat on a role-less div, which axe reports as incomplete, not a violation.
      expect(results.incomplete.map((rule) => rule.id)).not.toContain('aria-prohibited-attr');
    },
  );
});
