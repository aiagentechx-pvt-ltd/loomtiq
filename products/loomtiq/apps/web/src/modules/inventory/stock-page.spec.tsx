import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inventorySample, MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import StockPage from './stock-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({ grants: [] }),
);

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  httpInventoryReadApi: () => new MemoryInventoryReadApi(),
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

const stockRight = { module: 'inventory', menu: 'stock', actions: ['view'] };
const transferRight = { module: 'inventory', menu: 'transfer', actions: ['save'] };
const [availableLine] = inventorySample.lines.filter((line) => line.status === 'available');

afterEach(cleanup);

/** Opens the page on the first available line of the sample and returns its Move button. */
async function openMoveButton() {
  if (!availableLine?.handlingUnit) throw new Error('The sample has no such unit.');
  const { code } = availableLine.handlingUnit;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/inventory/stock']}>
        <StockPage />
      </MemoryRouter>
    </UiKitProvider>,
  );
  const table = within(await screen.findByRole('table', { name: 'Stock' }));
  const [firstItem] = table.getAllByRole('button', { name: /^ITEM-/ });
  if (firstItem === undefined) throw new Error('The table has no line.');
  fireEvent.click(firstItem);
  const card = within(await screen.findByRole('region', { name: code }));
  return card.getByRole('button', { name: 'Move' });
}

describe('the stock page', () => {
  it('#1765 TC5 turns Move on only with the transfer permission', async () => {
    session.grants = [stockRight];
    expect(await openMoveButton()).toBeDisabled();
    cleanup();

    session.grants = [stockRight, transferRight];
    expect(await openMoveButton()).toBeEnabled();
  });
});
