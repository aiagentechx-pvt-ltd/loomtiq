import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const session = vi.hoisted((): { grants: MenuResponse['menus'] } => ({ grants: [] }));
const screenProps = vi.hoisted((): { historyGoodsReceiptId: (string | undefined)[] } => ({
  historyGoodsReceiptId: [],
}));

vi.mock('@loomtiq/inventory/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory/ui')>()),
  listLocations: vi.fn(),
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/purchasing/ui')>();
  return {
    ...original,
    httpPurchasingApi: () => memoryApi.current,
    ReceivingScreen: (props: ComponentProps<typeof original.ReceivingScreen>) => {
      screenProps.historyGoodsReceiptId.push(props.historyGoodsReceiptId);
      return <original.ReceivingScreen {...props} />;
    },
  };
});

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

const receivingGrants: MenuResponse['menus'] = [
  { module: 'purchasing', menu: 'goods-receipt', actions: ['save'] },
  { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
];
const worklistGrant = { module: 'quality', menu: 'request', actions: ['view'] };
const putAwayGrant = { module: 'inventory', menu: 'put-away', actions: ['save'] };

const goodsReceiptId = '0199b2a0-7c31-7abc-8def-000000000081';
const otherExpectedReceiptId = '0199b2a0-7c31-7abc-8def-000000000082';

const quarantineIds = {
  first: '0199b2a0-7c31-7abc-8def-0000000a0001',
  second: '0199b2a0-7c31-7abc-8def-0000000a0002',
};

function location(id: string, code: string, type: string): LocationRow {
  return { id, code, name: code, type, path: code };
}

function answerLocations(rows: LocationRow[]) {
  vi.mocked(listLocations).mockImplementation((_fetch, query) =>
    Promise.resolve({
      rows: rows.filter(
        (row) => query?.type === undefined || query.type.split(',').includes(row.type),
      ),
      nextPageToken: null,
    }),
  );
}

function LabelsRoute() {
  return <p>Labels route {useLocation().pathname}</p>;
}

function PathProbe() {
  return <output aria-label="Current path">{useLocation().pathname}</output>;
}

function SearchProbe() {
  return <output aria-label="Current search">{useLocation().search}</output>;
}

function renderPage(
  search = '',
  api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
): MemoryPurchasingApi {
  memoryApi.current = api;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter
        initialEntries={[`/purchasing/receiving/${receivingSampleIds.expectedReceipt}${search}`]}
      >
        <Routes>
          <Route path="/purchasing/receiving/*" element={<ReceivingPage />} />
          <Route path="/purchasing/labels/*" element={<LabelsRoute />} />
          <Route path="*" element={null} />
        </Routes>
        <Link to={`/purchasing/receiving/${otherExpectedReceiptId}`}>Another receipt</Link>
        <PathProbe />
        <SearchProbe />
      </MemoryRouter>
    </UiKitProvider>,
  );
  return api;
}

beforeEach(() => {
  session.grants = receivingGrants;
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  screenProps.historyGoodsReceiptId = [];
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

  it('PICK-09 TC3 asks for quality places only, with 40 storage places around', async () => {
    const storagePlaces = Array.from({ length: 40 }, (_, index) =>
      location(
        `0199b2a0-7c31-7abc-8def-0000000b${String(index).padStart(4, '0')}`,
        `BIN-${index}`,
        'storage',
      ),
    );
    answerLocations([
      ...storagePlaces,
      location(quarantineIds.first, 'QUAR-01', 'quality'),
      location(quarantineIds.second, 'QUAR-02', 'quality'),
    ]);
    renderPage();

    const choice = await screen.findByRole('combobox', { name: /Location/ });
    expect(listLocations).toHaveBeenCalledWith(fetch, { type: 'quality', pageSize: 500 });
    expect(screen.getByTitle('QUAR-01')).toBeInTheDocument();
    fireEvent.mouseDown(choice);
    expect(await screen.findAllByTitle('QUAR-02')).not.toHaveLength(0);
    expect(screen.queryByTitle('BIN-0')).toBeNull();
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

  it('INS-T10 TC3 gives the receiving screen the goods receipt id from the URL for its history', async () => {
    answerLocations([location(quarantineIds.first, 'QUAR-01', 'quality')]);
    renderPage(`?goodsReceipt=${goodsReceiptId}`);
    await screen.findByRole('combobox', { name: /Location/ });

    expect(screenProps.historyGoodsReceiptId).toContain(goodsReceiptId);
  });

  it('INS-T10 TC3 gives the receiving screen no goods receipt id when the URL has none', async () => {
    answerLocations([location(quarantineIds.first, 'QUAR-01', 'quality')]);
    renderPage();
    await screen.findByRole('combobox', { name: /Location/ });

    expect(screenProps.historyGoodsReceiptId).not.toHaveLength(0);
    expect(new Set(screenProps.historyGoodsReceiptId)).toEqual(new Set([undefined]));
  });
});

describe('receiving page review and labels wiring', () => {
  async function openPage(search = '', api?: MemoryPurchasingApi) {
    answerLocations([location(quarantineIds.first, 'QUAR-01', 'quality')]);
    return renderPage(search, api);
  }

  const reviewHeading = /^Review & confirm — ER-/;
  const workHeading = /^ER-\S+ · /;

  it('RCV-U11 TC1 shows the review for ?step=review once a draft exists', async () => {
    const api = await openPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
    await screen.findByText(/^Saved \d{2}:\d{2}$/);
    cleanup();
    await openPage('?step=review', api);

    expect(
      await screen.findByRole('heading', { name: reviewHeading }, { timeout: 15_000 }),
    ).toBeInTheDocument();
  });

  it('RCV-U11 TC1 shows the receiving page for ?step=review when there is no draft', async () => {
    await openPage('?step=review');

    expect(await screen.findByRole('heading', { name: workHeading })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: reviewHeading })).toBeNull();
    // The page is told the review cannot show and removes step from the address.
    await waitFor(() => {
      const search = screen.getByLabelText('Current search');
      expect(new URLSearchParams(search.textContent ?? '').get('step')).toBeNull();
    });
  });

  it('RCV-U11 TC2 writes ?step=review when the review opens and removes it on Back, keeping goodsReceipt', async () => {
    await openPage(`?goodsReceipt=${goodsReceiptId}`);

    fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
    await screen.findByRole('heading', { name: reviewHeading }, { timeout: 15_000 });
    const search = screen.getByLabelText('Current search');
    expect(new URLSearchParams(search.textContent ?? '').get('step')).toBe('review');
    expect(new URLSearchParams(search.textContent ?? '').get('goodsReceipt')).toBe(goodsReceiptId);

    fireEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));
    await screen.findByRole('heading', { name: workHeading });
    expect(new URLSearchParams(search.textContent ?? '').get('step')).toBeNull();
    expect(new URLSearchParams(search.textContent ?? '').get('goodsReceipt')).toBe(goodsReceiptId);
  });

  it('RCV-U11 TC3 sends Print package labels to the labels route of this receipt', async () => {
    await openPage();

    fireEvent.click(await screen.findByRole('button', { name: /Print package labels/ }));

    expect(
      await screen.findByText(
        `Labels route /purchasing/labels/${receivingSampleIds.expectedReceipt}`,
      ),
    ).toBeInTheDocument();
  });
});

describe('receiving page after the receipt is confirmed', () => {
  async function openReview(api?: MemoryPurchasingApi) {
    answerLocations([location(quarantineIds.first, 'QUAR-01', 'quality')]);
    renderPage('', api);
    fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
    return screen.findByRole('button', { name: 'Confirm GRN' });
  }

  async function confirmReceipt() {
    fireEvent.click(await openReview());
    return screen.findByRole('region', { name: 'Next steps' });
  }

  it.each([
    ['Open the inspection worklist', '/quality/worklist'],
    ['Open put-away', '/inventory/put-away'],
    ['Back to inbound', '/purchasing/inbound'],
  ])('#88 TC2 offers %s, which opens %s', async (name, path) => {
    session.grants = [...receivingGrants, worklistGrant, putAwayGrant];
    const nextSteps = await confirmReceipt();

    fireEvent.click(within(nextSteps).getByRole('button', { name }));

    expect(screen.getByLabelText('Current path')).toHaveTextContent(path);
  });

  it('#88 TC2 says that the receipt is confirmed', async () => {
    const nextSteps = await confirmReceipt();

    expect(within(nextSteps).getByText('The receipt is confirmed.')).toBeInTheDocument();
  });

  it('#88 TC2 shows no next steps before the receipt is confirmed', async () => {
    await openReview();

    expect(screen.queryByRole('region', { name: 'Next steps' })).toBeNull();
  });

  it('#88 TC2 shows no next steps when the confirm is refused', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const confirm = vi.spyOn(api, 'confirmGoodsReceipt').mockResolvedValue({
      ok: false,
      failure: { code: 'WRITE-001', message: 'The receipt was not confirmed.', fields: [] },
    });
    fireEvent.click(await openReview(api));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(await screen.findByText('The receipt was not confirmed.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Next steps' })).toBeNull();
  });

  it('#88 TC2 hides the next steps when another receipt opens', async () => {
    await confirmReceipt();

    fireEvent.click(screen.getByRole('link', { name: 'Another receipt' }));

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Next steps' })).toBeNull();
    });
  });

  it.each([
    [
      'no worklist without the inspection right',
      [putAwayGrant],
      ['Open put-away', 'Back to inbound'],
    ],
    [
      'no put-away without the put-away right',
      [worklistGrant],
      ['Open the inspection worklist', 'Back to inbound'],
    ],
    ['only the way back with neither right', [], ['Back to inbound']],
  ])('#88 TC3 offers %s', async (_offer, grants, names) => {
    session.grants = [...receivingGrants, ...grants];
    const nextSteps = await confirmReceipt();

    const buttons = within(nextSteps).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(names);
  });

  it('#88 TC3 does not mention held items without the inspection right', async () => {
    const nextSteps = await confirmReceipt();

    expect(within(nextSteps).queryByText(/held for inspection/)).toBeNull();
  });
});
