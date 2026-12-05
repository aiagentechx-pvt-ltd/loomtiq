import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocationRow } from '@loomtiq/contracts';
import { listLocations } from '@loomtiq/inventory/ui';
import {
  MemoryPurchasingApi,
  receivingSampleIds,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import ReceivingPage from './receiving-page';

const memoryApi = vi.hoisted((): { current: MemoryPurchasingApi | null } => ({ current: null }));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  listLocations: vi.fn(),
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => memoryApi.current,
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: {
      menus: [{ module: 'purchasing', menu: 'goods-receipt', actions: ['save'] }],
    } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

const quarantineIds = {
  first: '0199b2a0-7c31-7abc-8def-0000000a0001',
  second: '0199b2a0-7c31-7abc-8def-0000000a0002',
};

function location(id: string, code: string, type: string): LocationRow {
  return { id, code, name: code, type, path: code };
}

function answerLocations(rows: LocationRow[]) {
  vi.mocked(listLocations).mockResolvedValue({ rows });
}

function renderPage(): MemoryPurchasingApi {
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  memoryApi.current = api;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[`/purchasing/receiving/${receivingSampleIds.expectedReceipt}`]}>
        <Routes>
          <Route path="/purchasing/receiving/*" element={<ReceivingPage />} />
        </Routes>
      </MemoryRouter>
    </UiKitProvider>,
  );
  return api;
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('receiving page quarantine location', () => {
  it('#63 TC1 offers only quality locations and defaults to the first one', async () => {
    answerLocations([
      location(receivingSampleIds.location, 'DOCK-01', 'receiving'),
      location(receivingSampleIds.otherLocation, 'BIN-01', 'storage'),
      location(quarantineIds.first, 'QUAR-01', 'quality'),
      location(quarantineIds.second, 'QUAR-02', 'quality'),
    ]);
    renderPage();

    const choice = await screen.findByRole('combobox', { name: /Location/ });
    expect(screen.getByTitle('QUAR-01')).toBeInTheDocument();
    fireEvent.mouseDown(choice);
    expect(await screen.findAllByTitle('QUAR-02')).not.toHaveLength(0);
    expect(screen.queryByTitle('DOCK-01')).toBeNull();
    expect(screen.queryByTitle('BIN-01')).toBeNull();
  });

  it('#63 TC2 shows the no-quarantine message instead of access denied', async () => {
    answerLocations([location(receivingSampleIds.location, 'DOCK-01', 'receiving')]);
    renderPage();

    expect(
      await screen.findByText(
        'No quarantine location is set up. Ask an administrator to add a location of type quality.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/AUTH-005/)).toBeNull();
  });

  it('#63 TC3 saves each line with the chosen quality location id', async () => {
    answerLocations([
      location(receivingSampleIds.otherLocation, 'BIN-01', 'storage'),
      location(quarantineIds.first, 'QUAR-01', 'quality'),
    ]);
    const api = renderPage();
    await screen.findByRole('combobox', { name: /Location/ });
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(save).toHaveBeenCalled();
    });
    const lines = save.mock.calls[0]?.[0].lines ?? [];
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.map((line) => line.toLocationId)).toEqual(lines.map(() => quarantineIds.first));
  });
});
