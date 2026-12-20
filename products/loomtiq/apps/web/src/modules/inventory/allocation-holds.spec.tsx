import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { AllocationBoard, MemoryMaterialRequestApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

async function renderedHolds() {
  const view = render(
    <UiKitProvider>
      <AllocationBoard
        api={new MemoryMaterialRequestApi()}
        issueHref={(id) => `/issue/${id}`}
        canAllocate
      />
    </UiKitProvider>,
  );
  await screen.findByRole('table', { name: 'Allocation board' });
  const card = screen.getByRole('region', { name: 'Who is holding stock' });
  return { view, card };
}

describe('allocation board holds slot', () => {
  it('#824 TC1 titles the card, says its caption, names six columns and says nothing is listed yet', async () => {
    const { card } = await renderedHolds();

    expect(within(card).getByText('Holds that have waited long for an issue')).toBeInTheDocument();
    expect(
      within(card)
        .getAllByRole('columnheader')
        .map((heading) => heading.textContent),
    ).toEqual(['Hold', 'Held for', 'Item · lot', 'Quantity', 'Days held', 'Held by']);
    expect(within(card).getByText('Long-held stock is not listed here yet.')).toBeInTheDocument();
  });

  it('#824 TC2 Release and Ask the holder are off, each tied to its reason', async () => {
    const { card } = await renderedHolds();

    const release = within(card).getByRole('button', { name: 'Release' });
    const ask = within(card).getByRole('button', { name: 'Ask the holder' });
    expect(release).toBeDisabled();
    expect(ask).toBeDisabled();
    expect(release).toHaveAccessibleDescription(
      'Releasing a hold from this board is not built yet.',
    );
    expect(ask).toHaveAccessibleDescription('Messages to the holder are not set up yet.');
  });

  it('#824 TC3 adds no button whose name matches allocate to the holds card', async () => {
    const { card } = await renderedHolds();

    expect(within(card).queryByRole('button', { name: /llocate/ })).toBeNull();
  });

  it('#824 TC4 the board with the holds card has no axe violations', async () => {
    const { view } = await renderedHolds();
    await screen.findByText('by released stock');

    const results = await axe.run(view.container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
