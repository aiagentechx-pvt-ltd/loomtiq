import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { CountTabs, StatusTabs } from './list-chrome';

afterEach(cleanup);

const countTabs = (
  <CountTabs
    aria-label="Request status"
    items={[
      { key: 'waiting', label: 'Waiting', count: 3 },
      { key: 'answered', label: 'Answered', count: null },
    ]}
    active="waiting"
    onChange={() => undefined}
  />
);

const statusTabs = (
  <StatusTabs aria-label="Users" active="active" activeCount={120} inactiveCount={8} />
);

const drawTabs = (tabs: ReactElement, scheme: 'light' | 'dark') =>
  render(<UiKitProvider colorScheme={scheme}>{tabs}</UiKitProvider>);

describe.each(['light', 'dark'] as const)('list tabs in %s', (scheme) => {
  it('#776 TC1 CountTabs names its tablist', () => {
    drawTabs(countTabs, scheme);
    expect(screen.getByRole('tablist', { name: 'Request status' })).toContainElement(
      screen.getByRole('tab', { name: 'Waiting 3' }),
    );
  });

  it('#776 TC2 StatusTabs names its tablist', () => {
    drawTabs(statusTabs, scheme);
    expect(screen.getByRole('tablist', { name: 'Users' })).toContainElement(
      screen.getByRole('tab', { name: 'Active 120' }),
    );
  });

  it.each([
    ['CountTabs', countTabs],
    ['StatusTabs', statusTabs],
  ])('#776 TC3 %s has no label on a role-less element', async (_name, tabs) => {
    const { container } = drawTabs(tabs, scheme);
    const results = await axe.run(container, { resultTypes: ['violations', 'incomplete'] });
    expect(results.violations).toEqual([]);
    // axe reports a label on a role-less div as incomplete, not as a violation.
    expect(results.incomplete.map((rule) => rule.id)).not.toContain('aria-prohibited-attr');
  });
});
