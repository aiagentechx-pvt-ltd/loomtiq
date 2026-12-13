import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InboundBoardRow } from '@loomtiq/contracts';
import { MemoryPurchasingReadApi } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import InboundPage from './inbound-page';

const memoryApi = vi.hoisted((): { current: MemoryPurchasingReadApi | null } => ({
  current: null,
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => memoryApi.current,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: {
      menus: [{ module: 'purchasing', menu: 'expected-receipt', actions: ['view'] }],
    } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

const goodsReceiptId = '0199b2a0-7c31-7abc-8def-000000000081';

afterEach(cleanup);

function WhereAmI() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

async function renderInbound(goodsReceipt: string | null) {
  const page = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 100 });
  const sample = page.rows.find((row) => row.expectedReceiptId !== null);
  if (!sample?.expectedReceiptNumber || sample.expectedReceiptId === null) {
    throw new Error('The sample has no expected receipt.');
  }
  const row: InboundBoardRow = { ...sample, goodsReceiptId: goodsReceipt };
  memoryApi.current = new MemoryPurchasingReadApi([row]);
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={['/purchasing/inbound']}>
        <Routes>
          <Route path="/purchasing/inbound" element={<InboundPage />} />
          <Route path="/purchasing/receiving/*" element={<WhereAmI />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
  const table = await screen.findByRole('table', { name: 'Inbound' });
  fireEvent.click(within(table).getByRole('button', { name: sample.expectedReceiptNumber }));
  return sample.expectedReceiptId;
}

describe('inbound page', () => {
  it('INS-T10 TC3 opens a row with a goods receipt on the receiving page with its id in the URL', async () => {
    const expectedReceiptId = await renderInbound(goodsReceiptId);

    expect((await screen.findByTestId('where')).textContent).toBe(
      `/purchasing/receiving/${expectedReceiptId}?goodsReceipt=${goodsReceiptId}`,
    );
  });

  it('INS-T10 TC3 opens a row without a goods receipt with no goods receipt in the URL', async () => {
    const expectedReceiptId = await renderInbound(null);

    expect((await screen.findByTestId('where')).textContent).toBe(
      `/purchasing/receiving/${expectedReceiptId}`,
    );
  });
});
