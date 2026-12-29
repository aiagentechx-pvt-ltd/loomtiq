import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';
import {
  decisionsReadAt,
  differingCount,
  disputedReceipt,
  failedDocument,
  waitingLot,
} from './decision-samples';
import { DecisionsCard, type DecisionsCardProps } from './decisions-card';
import { TellPageProvider, type TellPage } from './exported-figures';

/** Each list as its server sends it, with rows that need no decision among the others. */
function listsWith() {
  const onePage = { nextPageToken: null };
  return {
    lotApi: {
      worklist: vi.fn<NonNullable<DecisionsCardProps['lotApi']>['worklist']>(() =>
        Promise.resolve({ ...onePage, rows: [waitingLot], countsByState: [] }),
      ),
    },
    receiptApi: {
      inboundBoard: vi.fn<NonNullable<DecisionsCardProps['receiptApi']>['inboundBoard']>(() =>
        Promise.resolve({
          ...onePage,
          rows: [
            {
              ...disputedReceipt,
              expectedReceiptId: '0199b2a0-7c31-7abc-8def-710000000009',
              expectedReceiptNumber: 'ER-CLEAN',
              discrepancyCount: 0,
            },
            disputedReceipt,
          ],
        }),
      ),
    },
    countApi: {
      counts: vi.fn<NonNullable<DecisionsCardProps['countApi']>['counts']>(() =>
        Promise.resolve({
          ...onePage,
          rows: [
            {
              ...differingCount,
              stockCountId: '0199b2a0-7c31-7abc-8def-720000000009',
              number: 'CNT-MATCHED',
              varianceLineCount: 0,
            },
            differingCount,
          ],
        }),
      ),
    },
    postingApi: {
      deliveries: vi.fn<NonNullable<DecisionsCardProps['postingApi']>['deliveries']>(() =>
        Promise.resolve({ ...onePage, rows: [failedDocument], openCount: 1 }),
      ),
    },
  };
}

function renderCard(
  props: Partial<DecisionsCardProps>,
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <DecisionsCard
        rights={{ canDecideLots: true, canOpenReceipts: true }}
        onOpenPath={vi.fn()}
        {...props}
      />
    </UiKitProvider>,
  );
}

/**
 * The card with a page around it that keeps what the card tells for the export. The card tells it
 * after it has drawn, so a test waits for it.
 */
function renderExportedCard(lists: Pick<DecisionsCardProps, 'lotApi' | 'countApi'>) {
  const tellPage = vi.fn<TellPage>();
  render(
    <UiKitProvider timeZone="UTC">
      <TellPageProvider tellPage={tellPage}>
        <DecisionsCard
          {...lists}
          rights={{ canDecideLots: true, canOpenReceipts: true }}
          onOpenPath={vi.fn()}
        />
      </TellPageProvider>
    </UiKitProvider>,
  );
  const exportedMeasures = () => {
    const shown = tellPage.mock.lastCall?.[1];
    return shown?.kind === 'ready' ? shown.rows.map(({ measure }) => measure) : shown;
  };
  return { exportedMeasures };
}

async function rowTexts() {
  const table = await screen.findByRole('table', { name: 'Needs a decision' });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(decisionsReadAt);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('decisions card', () => {
  it('#1284 TC1 TC2 shows what needs a decision, oldest first, with its reason and age', async () => {
    renderCard(listsWith());

    expect(await rowTexts()).toEqual([
      ['GR-77120', 'Failed 3×', '31 h'],
      ['Lot LOT-7 · Steel bolt M8', 'Awaiting decision', '26 h'],
      ['ER-0918', '3 discrepancies', '19 h'],
      ['Count CNT-0007 · STO-B1, STO-B2', '2 lines differ', '8 h'],
    ]);
    expect(screen.queryByText(/older decision may be missing/)).toBeNull();
  });

  it('#1284 TC1 shows five at most and says when a list was longer than what was read', async () => {
    const { lotApi } = listsWith();
    const rows = Array.from({ length: 7 }, (_, index) => ({
      ...waitingLot,
      requestId: `0199b2a0-7c31-7abc-8def-74000000000${String(index)}`,
    }));
    lotApi.worklist.mockResolvedValue({ rows, nextPageToken: 'next', countsByState: [] });
    renderCard({ lotApi });

    expect(await rowTexts()).toHaveLength(5);
    expect(screen.getByText(/older decision may be missing/)).toBeVisible();
  });

  it('#1285 TC3 exports that a list was longer than what was read, and which branches it covers', async () => {
    const { lotApi, countApi } = listsWith();
    lotApi.worklist.mockResolvedValue({
      rows: [waitingLot],
      nextPageToken: 'next',
      countsByState: [],
    });
    const { exportedMeasures } = renderExportedCard({ lotApi, countApi });
    await rowTexts();

    await waitFor(() => {
      expect(exportedMeasures()).toEqual([
        'Lot LOT-7 · Steel bolt M8: Awaiting decision',
        'Count CNT-0007 · STO-B1, STO-B2: 2 lines differ',
        'A list is longer than what was read here, so an older decision may be missing.',
        'Oldest first. Lots are of the branch you work in, the rest of all your branches.',
      ]);
    });
  });

  it('#1285 TC1 exports that nothing waits for a decision', async () => {
    const { lotApi } = listsWith();
    lotApi.worklist.mockResolvedValue({ rows: [], nextPageToken: null, countsByState: [] });
    const { exportedMeasures } = renderExportedCard({ lotApi });
    await screen.findByText('Nothing waits for a decision.');

    await waitFor(() => {
      expect(exportedMeasures()).toEqual(['Nothing waits for a decision.']);
    });
  });

  it('#1284 TC3 asks only the lists it was given and links to those', async () => {
    const { countApi } = listsWith();
    const onOpenPath = vi.fn();
    renderCard({ countApi, onOpenPath });

    expect(await rowTexts()).toHaveLength(1);
    const links = within(screen.getByRole('navigation', { name: 'Full lists' }));
    expect(links.getAllByRole('button').map((link) => link.textContent)).toEqual(['Stock counts']);

    await userEvent.setup().click(links.getByRole('button', { name: 'Stock counts' }));

    expect(onOpenPath).toHaveBeenCalledWith('/inventory/counts');
  });

  it.each([
    { given: 'lots alone', with: ['lotApi'], note: null },
    { given: 'no lots', with: ['countApi'], note: 'Oldest first. Of all your branches.' },
    {
      given: 'lots and another list',
      with: ['lotApi', 'countApi'],
      note: 'Oldest first. Lots are of the branch you work in, the rest of all your branches.',
    },
  ] as const)('#1284 TC3 says which branches it covers with $given', async (example) => {
    const lists = listsWith();
    renderCard(Object.fromEntries(example.with.map((name) => [name, lists[name]])));
    await rowTexts();

    expect(screen.queryByText(/^Oldest first/)?.textContent ?? null).toBe(example.note);
  });

  it('#1284 TC4 keeps the other rows, names the list that failed and reads it again', async () => {
    const lists = listsWith();
    lists.receiptApi.inboundBoard.mockRejectedValueOnce(new Error('Purchasing is down.'));
    renderCard(lists);

    expect(await rowTexts()).toHaveLength(3);
    expect(screen.getByText('Did not load: Inbound')).toBeVisible();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: 'ER-0918' })).toBeVisible();
    expect(screen.queryByText('Did not load: Inbound')).toBeNull();
  });

  it('#1284 TC4 shows the error of the card when no list loads', async () => {
    const { lotApi } = listsWith();
    lotApi.worklist.mockRejectedValueOnce(new Error('Quality is down.'));
    renderCard({ lotApi });

    expect(await screen.findByText('Open decisions could not be loaded.')).toBeVisible();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(await rowTexts()).toHaveLength(1);
  });

  it('#1284 TC5 opens a row at its own page', async () => {
    const { lotApi } = listsWith();
    const onOpenPath = vi.fn();
    renderCard({ lotApi, onOpenPath });

    await userEvent.setup().click(await screen.findByRole('button', { name: /^Lot LOT-7/ }));
    expect(onOpenPath).toHaveBeenCalledWith(`/quality/requests/${waitingLot.requestId}`);
  });

  it('#1284 TC5 shows the name of a row as text without the right to open it', async () => {
    const { lotApi } = listsWith();
    renderCard({ lotApi, rights: { canDecideLots: false, canOpenReceipts: false } });
    expect(await screen.findByRole('cell', { name: /^Lot LOT-7/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Lot LOT-7/ })).toBeNull();
  });

  it('#1284 TC2 says when nothing waits for a decision', async () => {
    const { lotApi } = listsWith();
    lotApi.worklist.mockResolvedValue({ rows: [], nextPageToken: null, countsByState: [] });
    renderCard({ lotApi });

    expect(await screen.findByText('Nothing waits for a decision.')).toBeVisible();
  });

  it.each(['light', 'dark'] as const)('#1284 TC5 has no axe violations in %s', async (scheme) => {
    const lists = listsWith();
    lists.countApi.counts.mockRejectedValue(new Error('Inventory is down.'));
    const { container } = renderCard(lists, scheme);
    await rowTexts();

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
