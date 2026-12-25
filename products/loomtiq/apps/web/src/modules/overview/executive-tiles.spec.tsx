import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReceivingMeasures, StockMeasures } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { ExecutiveTiles, type ExecutiveTilesProps } from './executive-tiles';
import { receivingSample } from './receiving-sample';

const stockSample: StockMeasures = {
  stockLines: 500,
  heldStockLines: 43,
  packagesInInspection: 0,
  packagesAwaitingPutAway: 0,
};

/** The sample with other figures for one or both of its measures. */
function receiving(
  dockToStock: Partial<ReceivingMeasures['dockToStock']>,
  confirmedSameDay: Partial<ReceivingMeasures['confirmedSameDay']> = {},
): ReceivingMeasures {
  return {
    ...receivingSample,
    dockToStock: { ...receivingSample.dockToStock, ...dockToStock },
    confirmedSameDay: { ...receivingSample.confirmedSameDay, ...confirmedSameDay },
  };
}

function apisWith(measures: ReceivingMeasures = receivingSample, stock = stockSample) {
  return {
    receivingApi: { receivingMeasures: vi.fn(() => Promise.resolve(measures)) },
    stockApi: { stockMeasures: vi.fn(() => Promise.resolve(stock)) },
  };
}

function renderTiles(props: Partial<ExecutiveTilesProps>) {
  render(
    <UiKitProvider timeZone="UTC">
      <ExecutiveTiles period="this_week" onOpenInbound={vi.fn()} onOpenStock={vi.fn()} {...props} />
    </UiKitProvider>,
  );
}

const loadedStatus = 'Receiving measures: loaded';

afterEach(cleanup);

describe('executive tiles', () => {
  it('#1281 TC1 shows the tiles in order with their figure and change', async () => {
    renderTiles(apisWith());

    await screen.findByText(loadedStatus);
    await screen.findByText('Stock on hold: loaded');

    expect(screen.getAllByRole('button').map((tile) => tile.textContent)).toEqual([
      'Dock-to-stock (median)31.5 h▲Up 4.2 h vs the period before3 receipts still in inspection',
      'Receipts confirmed same day78.0%▲Up 6.0 points vs the period before',
      'Stock on hold8.6%of stock lines, now',
    ]);
  });

  it('#1281 TC1 shows zero, not a dash, when nothing of a real whole counts', async () => {
    const nothingSameDay = { sameDay: 0, confirmed: 4 };
    renderTiles(
      apisWith(receiving({}, { current: nothingSameDay, previous: nothingSameDay }), {
        ...stockSample,
        heldStockLines: 0,
      }),
    );

    expect(
      await screen.findByRole('button', {
        name: 'Receipts confirmed same day 0.0% No change from the period before',
      }),
    ).toBeVisible();
    expect(await screen.findByRole('button', { name: /^Stock on hold 0\.0%/ })).toBeVisible();
  });

  it('#1281 TC1 says that the median did not change beside one waiting receipt', async () => {
    const sameMedian = { medianMinutes: 600, receiptCount: 2, waitingCount: 1 };
    renderTiles(apisWith(receiving({ current: sameMedian, previous: sameMedian })));

    expect(
      await screen.findByText('No change from the period before · 1 receipt still in inspection'),
    ).toBeVisible();
  });

  it('#1281 TC3 shows a dash and no change for a period with nothing to measure', async () => {
    renderTiles(
      apisWith(
        receiving(
          { current: { medianMinutes: null, receiptCount: 0, waitingCount: 2 } },
          { current: { sameDay: 0, confirmed: 0 } },
        ),
        { ...stockSample, stockLines: 0, heldStockLines: 0 },
      ),
    );

    await screen.findByText(loadedStatus);
    await screen.findByText('No stock on hand.');

    expect(screen.getAllByRole('button').map((tile) => tile.textContent)).toEqual([
      'Dock-to-stock (median)—Nothing to measure in this period · 2 receipts still in inspection',
      'Receipts confirmed same day—Nothing to measure in this period',
      'Stock on hold—No stock on hand.',
    ]);
  });

  it('#1281 TC3 shows the figure without a change when only the period before is empty', async () => {
    renderTiles(apisWith(receiving({}, { previous: { sameDay: 0, confirmed: 0 } })));

    expect(
      await screen.findByRole('button', { name: 'Receipts confirmed same day 78.0%' }),
    ).toBeVisible();
  });

  it('#1281 TC4 offers Try again on the tiles of the failed read only and reads it once more', async () => {
    const apis = apisWith();
    apis.receivingApi.receivingMeasures.mockRejectedValueOnce(new Error('Purchasing is down.'));
    renderTiles(apis);
    await screen.findByText('Receiving measures: did not load');
    await screen.findByText('Stock on hold: loaded');
    const failedTiles = screen.getAllByRole('button', { name: /Did not load\. Try again$/ });
    expect(failedTiles).toHaveLength(2);

    await userEvent.setup().click(screen.getByRole('button', { name: /^Dock-to-stock/ }));

    await screen.findByText(loadedStatus);
    expect(screen.getByRole('button', { name: /^Dock-to-stock \(median\) 31\.5 h/ })).toHaveFocus();
    expect(screen.getByRole('button', { name: /78\.0%/ })).toBeVisible();
    expect(apis.receivingApi.receivingMeasures).toHaveBeenCalledTimes(2);
    expect(apis.stockApi.stockMeasures).toHaveBeenCalledTimes(1);
  });

  it('#1281 TC4 can try again more than once', async () => {
    const apis = apisWith();
    apis.stockApi.stockMeasures
      .mockRejectedValueOnce(new Error('Stock is down.'))
      .mockRejectedValueOnce(new Error('Stock is still down.'));
    renderTiles({ stockApi: apis.stockApi });
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: /Try again$/ }));
    await waitFor(() => {
      expect(apis.stockApi.stockMeasures).toHaveBeenCalledTimes(2);
    });
    await user.click(await screen.findByRole('button', { name: /Try again$/ }));

    expect(await screen.findByRole('button', { name: /^Stock on hold 8\.6%/ })).toBeVisible();
  });

  it('#1281 TC4 stays on the page when Try again is pressed twice', async () => {
    const receivingMeasures = vi
      .fn<() => Promise<ReceivingMeasures>>()
      .mockRejectedValueOnce(new Error('Purchasing is down.'))
      .mockReturnValue(new Promise(() => undefined));
    const onOpenInbound = vi.fn();
    renderTiles({ receivingApi: { receivingMeasures }, onOpenInbound });

    await userEvent.setup().dblClick(await screen.findByRole('button', { name: /^Dock-to-stock/ }));

    expect(await screen.findByText('Receiving measures: loading')).toBeInTheDocument();
    expect(receivingMeasures).toHaveBeenCalledTimes(2);
    expect(onOpenInbound).not.toHaveBeenCalled();
  });

  it('#1281 TC6 gives a rise the bad tone on dock-to-stock and the good tone on the same-day share', async () => {
    const { receivingApi, stockApi } = apisWith();
    stockApi.stockMeasures.mockRejectedValue(new Error('Stock is down.'));
    renderTiles({ receivingApi, stockApi });

    const badColour = (await screen.findByText('Did not load. Try again')).style.color;
    const longer = await screen.findByText(/4\.2 h vs the period before/);
    const higher = screen.getByText(/6\.0 points vs the period before/);

    expect(longer).toHaveTextContent('Up');
    expect(longer.style.color).toBe(badColour);
    expect(higher).toHaveTextContent('Up');
    expect(higher.style.color).not.toBe(badColour);
  });

  it('#1281 TC6 gives a fall the good tone on dock-to-stock and the bad tone on the same-day share', async () => {
    const { dockToStock, confirmedSameDay } = receivingSample;
    const { receivingApi, stockApi } = apisWith(
      receiving(
        { current: dockToStock.previous, previous: dockToStock.current },
        { current: confirmedSameDay.previous, previous: confirmedSameDay.current },
      ),
    );
    stockApi.stockMeasures.mockRejectedValue(new Error('Stock is down.'));
    renderTiles({ receivingApi, stockApi });

    const badColour = (await screen.findByText('Did not load. Try again')).style.color;
    const shorter = await screen.findByText(/4\.2 h vs the period before/);
    const lower = screen.getByText(/6\.0 points vs the period before/);

    expect(shorter).toHaveTextContent('Down');
    expect(shorter.style.color).not.toBe(badColour);
    expect(lower).toHaveTextContent('Down');
    expect(lower.style.color).toBe(badColour);
  });
});
