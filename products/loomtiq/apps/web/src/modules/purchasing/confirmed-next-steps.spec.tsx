import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { ConfirmedNextSteps } from './confirmed-next-steps';

type NextStepsProps = Parameters<typeof ConfirmedNextSteps>[0];

function renderNextSteps(rights: NextStepsProps, colorScheme: 'light' | 'dark' = 'light') {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <MemoryRouter>
        <ConfirmedNextSteps {...rights} />
      </MemoryRouter>
    </UiKitProvider>,
  );
}

afterEach(cleanup);

describe('next steps after a confirmed receipt', () => {
  it('#88 TC3 says where held items are only to a person who may open the worklist', () => {
    renderNextSteps({ canViewWorklist: true, canPutAway: false });
    expect(
      screen.getByText('Items held for inspection are on the inspection worklist.'),
    ).toBeInTheDocument();
    cleanup();

    renderNextSteps({ canViewWorklist: false, canPutAway: true });
    expect(screen.queryByText(/held for inspection/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open the inspection worklist' })).toBeNull();
  });

  it.each(['light', 'dark'] as const)('#88 TC3 has no axe violations in %s', async (scheme) => {
    const { container } = renderNextSteps({ canViewWorklist: true, canPutAway: true }, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
