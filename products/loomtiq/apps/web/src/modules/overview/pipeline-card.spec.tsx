import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ArrivalPackages, StockMeasures } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { PipelineCard, type PipelineCardProps } from './pipeline-card';

const arrivals: ArrivalPackages = {
  expectedNextSevenDays: 4820,
  atGateOrUnloading: 690,
  receiptOpen: 1060,
};
const stock: StockMeasures = {
  stockLines: 1240,
  heldStockLines: 31,
  packagesInInspection: 1494,
  packagesAwaitingPutAway: 412,
};

const arrivalsApi = (changes: Partial<ArrivalPackages> = {}) => ({
  arrivalPackages: vi.fn(() => Promise.resolve({ ...arrivals, ...changes })),
});
const stockApi = (changes: Partial<StockMeasures> = {}) => ({
  stockMeasures: vi.fn(() => Promise.resolve({ ...stock, ...changes })),
});

/** The text of each bar, in order, once the card has loaded. */
async function renderedBars(props: PipelineCardProps) {
  render(
    <UiKitProvider timeZone="UTC">
      <PipelineCard {...props} />
    </UiKitProvider>,
  );
  const list = await screen.findByRole('list');
  return within(list)
    .getAllByRole('listitem')
    .map((bar) => bar.textContent);
}

const bottleneck = () => screen.queryByText(/^Bottleneck/)?.textContent ?? null;

afterEach(cleanup);

describe('material pipeline card', () => {
  it('#1282 TC1 shows the five stages in order with their packages, each bar against the longest', async () => {
    expect(await renderedBars({ arrivalsApi: arrivalsApi(), stockApi: stockApi() })).toEqual([
      'Expected in 7 days4,820',
      'At the gate or unloading690',
      'Received, receipt open1,060',
      'In inspection1,494',
      'Released, awaiting put-away412',
    ]);
  });

  it('#1284 TC6 draws each bar against the longest one', async () => {
    await renderedBars({ arrivalsApi: arrivalsApi(), stockApi: stockApi() });

    const lengths = screen
      .getAllByRole('listitem')
      .map((bar) => bar.querySelector<HTMLElement>('i')?.style.width);
    expect(lengths).toEqual(['100%', '14.3%', '22%', '31%', '8.5%']);
  });

  it('#1282 TC2 names the largest stage after the expected one, with its share of those four', async () => {
    await renderedBars({ arrivalsApi: arrivalsApi(), stockApi: stockApi() });

    expect(bottleneck()).toBe(
      'Bottleneck: In inspection, with 40.9% of the packages in the last four stages.',
    );
  });

  it('#1282 TC2 names the earlier of two stages that hold as much', async () => {
    await renderedBars({
      arrivalsApi: arrivalsApi({ atGateOrUnloading: 5, receiptOpen: 20 }),
      stockApi: stockApi({ packagesInInspection: 20, packagesAwaitingPutAway: 5 }),
    });

    expect(bottleneck()).toMatch(/^Bottleneck: Received, receipt open, with 40\.0%/);
  });

  it.each([{ expectedNextSevenDays: 12 }, { expectedNextSevenDays: 0 }])(
    '#1282 TC2 names no bottleneck when nothing has arrived and $expectedNextSevenDays are expected',
    async ({ expectedNextSevenDays }) => {
      const bars = await renderedBars({
        arrivalsApi: arrivalsApi({ expectedNextSevenDays, atGateOrUnloading: 0, receiptOpen: 0 }),
        stockApi: stockApi({ packagesInInspection: 0, packagesAwaitingPutAway: 0 }),
      });

      expect(bars[0]).toBe(`Expected in 7 days${expectedNextSevenDays}`);
      expect(bars[4]).toBe('Released, awaiting put-away0');
      expect(bottleneck()).toBeNull();
    },
  );

  it('#1282 TC3 shows the three arrival stages, says what is left out and names no bottleneck', async () => {
    const bars = await renderedBars({ arrivalsApi: arrivalsApi() });

    expect(bars).toEqual([
      'Expected in 7 days4,820',
      'At the gate or unloading690',
      'Received, receipt open1,060',
    ]);
    expect(screen.getByText(/because you cannot see stock/)).toBeVisible();
    expect(bottleneck()).toBeNull();
  });

  it('#1282 TC3 shows the two stock stages to a person who cannot see arrivals', async () => {
    const bars = await renderedBars({ stockApi: stockApi() });

    expect(bars).toEqual(['In inspection1,494', 'Released, awaiting put-away412']);
    expect(screen.getByText(/because you cannot see arrivals/)).toBeVisible();
    expect(bottleneck()).toBeNull();
  });

  it('#1282 TC5 shows Try again instead of half the bars when one read fails, and reads both again', async () => {
    const failing = stockApi();
    failing.stockMeasures.mockRejectedValueOnce(new Error('The stock is down.'));
    const arriving = arrivalsApi();
    render(
      <UiKitProvider timeZone="UTC">
        <PipelineCard arrivalsApi={arriving} stockApi={failing} />
      </UiKitProvider>,
    );
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText('The material pipeline could not be loaded.')).toBeVisible();
    expect(screen.queryByRole('list')).toBeNull();

    await userEvent.setup().click(retry);

    expect(await screen.findAllByRole('listitem')).toHaveLength(5);
    expect(arriving.arrivalPackages).toHaveBeenCalledTimes(2);
  });
});
