// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import type { GateVisit } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { createGateSample } from './gate-sample';
import { GateOutCard } from './gate-out-card';

afterEach(cleanup);

function renderCard(visit: GateVisit | undefined, scheme: 'light' | 'dark' = 'light') {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme: scheme,
      children: createElement(GateOutCard, { visit, inset: false }),
    }),
  );
}

describe('gate out card', () => {
  it('#729 TC4 shows Gross in as Not set for a visit with no details', () => {
    renderCard(createGateSample().visit);
    expect(screen.queryByRole('heading', { name: 'Gate out — TRK-4471' })).not.toBeNull();
    expect(screen.getAllByText('Not set')).toHaveLength(4);
  });

  it('#729 TC5 asks to select a vehicle when none is given', () => {
    renderCard(undefined);
    expect(screen.queryByText('Select a vehicle to see its gate-out figures')).not.toBeNull();
    expect(screen.queryByText('Gross in')).toBeNull();
  });

  it('#729 TC8 tells the true gate-out rule', () => {
    renderCard(createGateSample().visit);
    expect(screen.queryByText(/can be recorded at any time/)).not.toBeNull();
    expect(screen.queryByText(/unloading/i)).toBeNull();
  });

  it.each(['light', 'dark'] as const)('#729 TC9 has no axe violations in %s', async (scheme) => {
    const { container } = renderCard(createGateSample().visit, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
