import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReceivingMeasures } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { DockToStockCard } from './dock-to-stock-card';
import { receivingSample } from './receiving-sample';

const readOf = (measures: ReceivingMeasures) => vi.fn(() => Promise.resolve(measures));

function renderCard(receivingMeasures = readOf(receivingSample)) {
  render(
    <UiKitProvider timeZone="UTC">
      <DockToStockCard api={{ receivingMeasures }} />
    </UiKitProvider>,
  );
}

const chartTable = { name: 'Dock-to-stock, median hours by week' };

afterEach(cleanup);

describe('dock-to-stock trend card', () => {
  it('#1282 TC4 the text table holds each week by its Monday, its hours, and no value for a week without receipts', async () => {
    renderCard();

    const table = await screen.findByRole('table', chartTable);
    const weeks = within(table)
      .getAllByRole('row')
      .slice(1, 1 + receivingSample.weeks.length)
      .map((row) => [
        within(row).getByRole('rowheader').textContent,
        within(row).getByRole('cell').textContent,
      ]);
    expect(weeks).toEqual([
      ['5 Oct 2026', '42.0'],
      ['12 Oct 2026', '39.8'],
      ['19 Oct 2026', '43.1'],
      ['26 Oct 2026', '38.4'],
      ['2 Nov 2026', 'No value'],
      ['9 Nov 2026', '39.2'],
      ['16 Nov 2026', '35.6'],
      ['23 Nov 2026', '36.4'],
      ['30 Nov 2026', '34.1'],
      ['7 Dec 2026', '35.0'],
      ['14 Dec 2026', '32.8'],
      ['21 Dec 2026', '31.5'],
    ]);
  });

  it('#1382 TC1 ends the text table with the target, so that a screen reader reads it', async () => {
    renderCard();

    const table = await screen.findByRole('table', chartTable);

    expect(within(table).getAllByRole('row').at(-1)).toHaveAccessibleName('Target 24 h 24');
  });

  it('#1282 TC4 says so in words when no week has a figure', async () => {
    renderCard(
      readOf({
        ...receivingSample,
        weeks: receivingSample.weeks.map((week) => ({
          ...week,
          medianMinutes: null,
          receiptCount: 0,
        })),
      }),
    );

    expect(
      await screen.findByText('No receipt of the last 12 weeks has a dock-to-stock time.'),
    ).toBeVisible();
    expect(screen.queryByRole('table', chartTable)).toBeNull();
  });

  it('#1282 TC5 shows Try again when the read fails, and the chart after it', async () => {
    const failingOnce = readOf(receivingSample);
    failingOnce.mockRejectedValueOnce(new Error('The purchasing service is down.'));
    renderCard(failingOnce);

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table', chartTable)).toBeInTheDocument();
  });
});
