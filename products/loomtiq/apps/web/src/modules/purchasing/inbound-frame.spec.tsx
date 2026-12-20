import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InboundBoard,
  MemoryPurchasingApi,
  MemoryPurchasingReadApi,
  packingListSampleFiles,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

function memoryApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

function renderBoard(withUpload: boolean) {
  const api = memoryApi();
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <InboundBoard
        api={withUpload ? api : new MemoryPurchasingReadApi()}
        packingListApi={withUpload ? api : undefined}
        onOpenRow={vi.fn()}
      />
    </UiKitProvider>,
  );
}

async function importSamplePackingList() {
  await screen.findByRole('table', { name: 'Inbound' });
  await userEvent.click(screen.getByRole('button', { name: 'Upload packing list (Excel)' }));
  await userEvent.click(await screen.findByLabelText(/Expected arrival/));
  fireEvent.click(await screen.findByTitle('2026-12-10'));
  await userEvent.upload(
    screen.getByLabelText('Packing list file'),
    new File(['sample'], packingListSampleFiles.clean, { type: 'text/csv' }),
  );
  await screen.findByRole('table', { name: 'Package rows' });
  await userEvent.click(screen.getByRole('button', { name: 'Import' }));
}

describe('inbound board frame', () => {
  it('#750 TC1 shows one title, the subtitle and the crumbs', async () => {
    renderBoard(true);
    await screen.findByRole('table', { name: 'Inbound' });

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Inbound control tower');
    expect(
      screen.getByText(
        'Everything arriving at this branch, from expected receipt to put-away, in one place. Confirmed goods receipts stay visible under History.',
      ),
    ).toBeInTheDocument();
    const crumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(crumbs.getByText('Warehouse · GRN')).toBeInTheDocument();
    expect(crumbs.getByText('Inbound control tower')).toBeInTheDocument();
  });

  it('#750 TC2 the upload button is in the header and opens the existing dialog', async () => {
    renderBoard(true);
    await screen.findByRole('table', { name: 'Inbound' });
    const header = screen.getByRole('heading', { level: 1 }).closest('.lq-page-heading');
    if (!(header instanceof HTMLElement)) {
      throw new Error('The page heading was not found.');
    }

    await userEvent.click(
      within(header).getByRole('button', { name: 'Upload packing list (Excel)' }),
    );

    expect(await screen.findByRole('dialog', { name: 'Upload packing list' })).toBeInTheDocument();
  });

  it('#750 TC2 without a packing list API the header has no upload', async () => {
    renderBoard(false);
    await screen.findByRole('table', { name: 'Inbound' });

    expect(
      screen.queryByRole('button', { name: 'Upload packing list (Excel)' }),
    ).not.toBeInTheDocument();
  });

  it('#750 TC3 New expected receipt is disabled and its reason is linked', async () => {
    renderBoard(true);
    await screen.findByRole('table', { name: 'Inbound' });

    const button = screen.getByRole('button', { name: 'New expected receipt' });
    expect(button).toBeDisabled();
    const reasonId = button.getAttribute('aria-describedby');
    expect(reasonId).not.toBeNull();
    expect(document.getElementById(reasonId ?? '')).toHaveTextContent(
      'Creating an expected receipt here is not built yet.',
    );
  });

  it('#750 TC4 the dock card has its heading, legend and the nothing-yet message', async () => {
    renderBoard(true);
    await screen.findByRole('table', { name: 'Inbound' });

    const card = screen.getByRole('region', { name: 'Dock schedule: today' });
    const legend = within(card).getByRole('list', { name: 'Legend' });
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Unloading', 'Booked', 'Late arrival']);
    expect(within(card).getByText('Dock booking is not set up yet')).toBeInTheDocument();
  });

  it('#750 TC5 the page reads header, tiles, dock card, then the board', async () => {
    renderBoard(true);
    const table = await screen.findByRole('table', { name: 'Inbound' });

    const title = screen.getByRole('heading', { level: 1 });
    const tile = screen.getByText('Expected today');
    const dock = screen.getByRole('region', { name: 'Dock schedule: today' });
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(title.compareDocumentPosition(tile) & follows).toBeTruthy();
    expect(tile.compareDocumentPosition(dock) & follows).toBeTruthy();
    expect(dock.compareDocumentPosition(table) & follows).toBeTruthy();
  });

  it('#750 TC6 an import shows its success alert under the header', async () => {
    renderBoard(true);
    await importSamplePackingList();

    const alert = await screen.findByText(/Imported ER-0002 with 2 packages/);
    const title = screen.getByRole('heading', { level: 1 });
    const tile = screen.getByText('Expected today');
    expect(title.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(alert.compareDocumentPosition(tile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('#750 TC6 an import is still reported when the package count cannot be read', async () => {
    const api = memoryApi();
    const board = api.inboundBoard.bind(api);
    const summary = api.inboundSummary.bind(api);
    const boardSpy = vi
      .spyOn(api, 'inboundBoard')
      .mockImplementation((query) =>
        query.search === 'ER-0002'
          ? Promise.reject(new Error('The board read failed.'))
          : board(query),
      );
    const summarySpy = vi.spyOn(api, 'inboundSummary').mockImplementation(() => summary());
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <InboundBoard api={api} packingListApi={api} onOpenRow={vi.fn()} />
      </UiKitProvider>,
    );
    await screen.findByRole('table', { name: 'Inbound' });
    const summaryReadsBefore = summarySpy.mock.calls.length;
    const boardReadsBefore = boardSpy.mock.calls.length;
    await importSamplePackingList();

    expect(await screen.findByText('Imported ER-0002.')).toBeInTheDocument();
    await waitFor(() => {
      expect(summarySpy.mock.calls.length).toBeGreaterThan(summaryReadsBefore);
    });
    const boardReadsAfter = boardSpy.mock.calls.slice(boardReadsBefore);
    expect(boardReadsAfter.some(([query]) => query.search !== 'ER-0002')).toBe(true);
  });

  it('#750 TC6 a slower earlier count does not replace the newer import alert', async () => {
    const api = memoryApi();
    const board = api.inboundBoard.bind(api);
    let releaseFirstCount: () => void = () => undefined;
    const firstCountReleased = new Promise<void>((resolve) => {
      releaseFirstCount = resolve;
    });
    const commit = api.commitPackingList.bind(api);
    const importNumbers = ['ER-0002', 'ER-0003'];
    vi.spyOn(api, 'commitPackingList').mockImplementation(async (request) => {
      const outcome = await commit(request);
      const number = importNumbers.shift();
      return outcome.ok && number !== undefined
        ? { ...outcome, result: { ...outcome.result, number } }
        : outcome;
    });
    vi.spyOn(api, 'inboundBoard').mockImplementation(async (query) => {
      if (query.search === 'ER-0002') {
        await firstCountReleased;
      }
      return board(query);
    });
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <InboundBoard api={api} packingListApi={api} onOpenRow={vi.fn()} />
      </UiKitProvider>,
    );
    await importSamplePackingList();
    await importSamplePackingList();
    expect(await screen.findByText('Imported ER-0003.')).toBeInTheDocument();

    releaseFirstCount();

    await waitFor(() => {
      expect(screen.getByText('Imported ER-0003.')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Imported ER-0002/)).not.toBeInTheDocument();
  });
});
