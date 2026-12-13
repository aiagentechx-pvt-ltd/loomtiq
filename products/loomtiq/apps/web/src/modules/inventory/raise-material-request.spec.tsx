import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { raiseMaterialRequestCommandSchema } from '@loomtiq/contracts';
import {
  InventoryCommandFailure,
  MemoryMaterialRequestApi,
  RaiseMaterialRequestScreen,
  materialRequestSample,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const placeId = '0199b2a0-7c31-7abc-8def-770000000001';
const productionPlaces = [{ value: placeId, label: 'PRD-1' }];
const [itemA, itemB] = materialRequestSample.items;
const itemACode = 'ITEM-A Item A';
const itemBCode = 'ITEM-B Item B';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-14T09:00:00.000Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderScreen() {
  const api = new MemoryMaterialRequestApi();
  const raise = vi.spyOn(api, 'raise');
  render(
    <UiKitProvider>
      <RaiseMaterialRequestScreen api={api} productionPlaces={productionPlaces} />
    </UiKitProvider>,
  );
  return { api, raise };
}

/** Opens a kit select and picks the option with this title. A closed dropdown stays in the page, so the newest one is used. */
function pick(selectName: string, optionTitle: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  const option = screen.getAllByTitle(optionTitle).at(-1);
  if (!option) {
    throw new Error(`No option ${optionTitle} for ${selectName}.`);
  }
  fireEvent.click(option);
}

/** PlainDateField: open the picker and pick the day by its YYYY-MM-DD title. */
async function chooseNeededBy(dateText: string) {
  await userEvent.click(screen.getByLabelText(/Needed by/));
  fireEvent.click(await screen.findByTitle(dateText));
}

async function typeQuantity(lineNumber: number, quantity: string) {
  const box = screen.getByRole('textbox', { name: `Quantity for line ${lineNumber}` });
  await userEvent.clear(box);
  if (quantity !== '') {
    await userEvent.type(box, quantity);
  }
}

/** A place and two lines, item A 20 and item B 10: a body the contract accepts. */
async function fillValidRequest() {
  pick('Production place', 'PRD-1');
  pick('Item for line 1', itemACode);
  await typeQuantity(1, '20');
  await userEvent.click(await screen.findByRole('button', { name: 'Add a line' }));
  pick('Item for line 2', itemBCode);
  await typeQuantity(2, '10');
}

/** The spinner leaves the button slowly, and its name reads "loading Raise request" until then. */
const raiseButton = () => screen.findByRole('button', { name: /Raise request/ });

describe('raise material request screen', () => {
  it('INS-T04 TC1 sends a body the contract accepts, with decimal strings and the branch date, and shows the new number', async () => {
    const { raise } = renderScreen();
    await screen.findByRole('table', { name: 'Items requested' });

    await fillValidRequest();
    await chooseNeededBy('2026-12-16');
    await userEvent.click(await raiseButton());

    expect(await screen.findByText('Raised MR-00003')).toBeInTheDocument();
    const [command] = raise.mock.calls[0] ?? [];
    expect(raiseMaterialRequestCommandSchema.safeParse(command).success).toBe(true);
    expect(command).toMatchObject({
      businessDate: '2026-12-14',
      neededBy: '2026-12-16',
      toLocationId: placeId,
      forDocument: null,
      lines: [
        { itemId: itemA?.itemId, variantId: null, quantity: { value: '20', unit: 'MTR' } },
        { itemId: itemB?.itemId, variantId: null, quantity: { value: '10', unit: 'PCE' } },
      ],
    });
  });

  const quantityWords = 'Type a number above zero, with a point for decimals.';
  const lineTwo = () =>
    within(screen.getByRole('table', { name: 'Items requested' })).getAllByRole('row')[2];
  /** The card holds the table and, below it, the problem about the lines as a whole. */
  const itemsTable = () => screen.getByRole('region', { name: 'Items requested' }).parentElement;
  const neededByError = () =>
    document.getElementById(`${screen.getByLabelText(/Needed by/).id}-error`);

  it.each([
    {
      mistake: 'the same item twice',
      change: async () => {
        pick('Item for line 2', itemACode);
      },
      shownIn: itemsTable,
      words: 'An item is on more than one line. Keep one line for each item.',
    },
    {
      mistake: 'a needed-by date before today',
      change: () => chooseNeededBy('2026-12-13'),
      shownIn: neededByError,
      words: 'Choose a date that is not before today.',
    },
    {
      mistake: 'a quantity of 0',
      change: () => typeQuantity(2, '0'),
      shownIn: lineTwo,
      words: quantityWords,
    },
    {
      mistake: 'a quantity of 1,5',
      change: () => typeQuantity(2, '1,5'),
      shownIn: lineTwo,
      words: quantityWords,
    },
    {
      mistake: 'an empty quantity',
      change: () => typeQuantity(2, ''),
      shownIn: lineTwo,
      words: quantityWords,
    },
  ])(
    'INS-T04 TC2 shows $mistake at its field and sends nothing',
    async ({ change, shownIn, words }) => {
      const { raise } = renderScreen();
      await screen.findByRole('table', { name: 'Items requested' });
      await fillValidRequest();

      await change();
      await userEvent.click(await raiseButton());

      await waitFor(() => {
        expect(shownIn()).toHaveTextContent(words);
      });
      expect(raise).not.toHaveBeenCalled();
    },
  );

  it('INS-T04 TC3 shows the refusal, keeps the values, and sends the retry with the same command id', async () => {
    const { raise } = renderScreen();
    raise.mockRejectedValueOnce(
      new InventoryCommandFailure({
        code: 'location_not_production',
        message: 'Stock is issued only to a production place.',
      }),
    );
    await screen.findByRole('table', { name: 'Items requested' });
    await fillValidRequest();

    await userEvent.click(await raiseButton());

    expect(
      await screen.findByText('Stock is issued only to a production place.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Quantity for line 1' })).toHaveValue('20');
    expect(screen.getByRole('textbox', { name: 'Quantity for line 2' })).toHaveValue('10');

    await userEvent.click(await raiseButton());

    expect(await screen.findByText('Raised MR-00003')).toBeInTheDocument();
    expect(raise).toHaveBeenCalledTimes(2);
    expect(raise.mock.calls[1]?.[0].commandId).toBe(raise.mock.calls[0]?.[0].commandId);
  });

  it('INS-T04 TC4 starts a new intent with a new command id after Raise another', async () => {
    const { raise } = renderScreen();
    await screen.findByRole('table', { name: 'Items requested' });
    await fillValidRequest();
    await userEvent.click(await raiseButton());
    expect(await screen.findByText('Raised MR-00003')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Raise another' }));
    expect(screen.getByRole('textbox', { name: 'Quantity for line 1' })).toHaveValue('');
    await fillValidRequest();
    await userEvent.click(await raiseButton());

    expect(await screen.findByText('Raised MR-00004')).toBeInTheDocument();
    expect(raise.mock.calls[1]?.[0].commandId).not.toBe(raise.mock.calls[0]?.[0].commandId);
  });
});
