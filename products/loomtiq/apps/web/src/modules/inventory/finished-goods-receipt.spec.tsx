import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  productionReportCommandSchema,
  type ProductionReportCommand,
  type ProductionResult,
  type RequestableItem,
} from '@loomtiq/contracts';
import { FinishedGoodsScreen, InventoryCommandFailure } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';

const itemId = '0199b2a0-7c31-7abc-8def-770000000001';
const variantId = '0199b2a0-7c31-7abc-8def-770000000002';
const otherVariantId = '0199b2a0-7c31-7abc-8def-770000000003';
const placeId = '0199b2a0-7c31-7abc-8def-770000000004';
const packageType = 'package_a';
const groupType = 'group_a';

const trackedItem: RequestableItem = {
  itemId,
  code: 'ITEM-A',
  name: 'Item A',
  baseUnit: 'H87',
  variants: [
    { id: variantId, code: 'M', label: 'Medium' },
    { id: otherVariantId, code: 'L', label: 'Large' },
  ],
  handlingUnitTracked: true,
};
const looseItem: RequestableItem = {
  itemId,
  code: 'ITEM-B',
  name: 'Item B',
  baseUnit: 'H87',
  variants: [],
  handlingUnitTracked: false,
};
const secondItem: RequestableItem = {
  ...trackedItem,
  itemId: '0199b2a0-7c31-7abc-8def-770000000005',
  code: 'ITEM-C',
  name: 'Item C',
};
const singleTrackedItem: RequestableItem = {
  ...trackedItem,
  itemId: '0199b2a0-7c31-7abc-8def-770000000006',
  code: 'ITEM-D',
  name: 'Item D',
  variants: [],
};
const unlistedVariantsItem: RequestableItem = { ...looseItem, variants: undefined };

const result: ProductionResult = {
  commandId: '0199b2a0-7c31-7abc-8def-770000000009',
  movementId: '0199b2a0-7c31-7abc-8def-770000000008',
  lineIds: [],
  consumed: [],
  produced: [],
};

afterEach(cleanup);

const refusal = (field: string, fieldMessage: string) =>
  new InventoryCommandFailure({
    code: 'unit_refused',
    message: 'The receipt is refused.',
    field,
    fieldMessage,
  });
const gatewayTimeout = () =>
  new CommandNotJudgedError(504, 'The server answered 504 without a refusal.');
const codedServerError = () => new CommandNotJudgedError(500, 'The write failed.');
const signedOut = () => new CommandNotJudgedError(401, 'Sign in again.');

function renderScreen(options: {
  item: RequestableItem;
  productionReport?: (command: ProductionReportCommand) => Promise<ProductionResult>;
  findItems?: (search: string) => Promise<readonly RequestableItem[]>;
  groupTypeKey?: string | null;
}) {
  const productionReport = vi.fn(options.productionReport ?? (() => Promise.resolve(result)));
  const findItems = vi.fn(options.findItems ?? (() => Promise.resolve([options.item])));
  const findPlaces = vi.fn(() =>
    Promise.resolve({ rows: [{ value: placeId, label: 'FG-01' }], nextPageToken: null }),
  );
  const onPosted = vi.fn();
  render(
    <UiKitProvider>
      <FinishedGoodsScreen
        api={{ productionReport }}
        findItems={findItems}
        findPlaces={findPlaces}
        packageTypeKey={packageType}
        groupTypeKey={options.groupTypeKey === undefined ? groupType : options.groupTypeKey}
        timeZone="UTC"
        onPosted={onPosted}
      />
    </UiKitProvider>,
  );
  return { productionReport, findItems, onPosted };
}

/** Opens a kit select and picks the option with this title. A closed dropdown stays in the page, so the newest one is used. */
async function pick(selectName: string, optionTitle: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  const option = (await screen.findAllByTitle(optionTitle)).at(-1);
  if (!option) {
    throw new Error(`No option ${optionTitle} for ${selectName}.`);
  }
  fireEvent.click(option);
}

async function findAndPickItem(optionTitle: string) {
  await userEvent.type(screen.getByRole('combobox', { name: 'Item' }), 'ite');
  await pick('Item', optionTitle);
}

async function typeInto(label: RegExp, text: string) {
  await userEvent.type(screen.getByRole('textbox', { name: label }), text);
}

const scanCode = (label: RegExp, code: string) => typeInto(label, `${code}{Enter}`);

/** What the page says at a code field: the scan box, its code and its problem. */
const codeField = (label: RegExp) => {
  const box = screen.getByRole('textbox', { name: label }).closest('div.lq-field');
  return within(box?.parentElement ?? document.body);
};

/** The place a field shows its problem: the element named by the error id of the field. */
const errorOf = (field: HTMLElement) => document.getElementById(`${field.id}-error`);

/** The job, the item, the variant, the quantity and the place; the unit codes are left to the test. */
async function fillGoods(item: RequestableItem) {
  await typeInto(/Production job/, 'JOB-0042');
  await findAndPickItem(`${item.code} ${item.name}`);
  if (item.variants?.length) {
    await pick('Variant', 'M Medium');
  }
  await typeInto(/Quantity/, '10');
  await pick('Place', 'FG-01');
}

/** Fills the goods and presses Receive; the first reply is the one whose answer is lost. */
async function sendWithLostAnswer(replies: (() => Promise<ProductionResult>)[]) {
  const sent = renderScreen({
    item: looseItem,
    productionReport: () => replies.shift()?.() ?? Promise.resolve(result),
  });
  await fillGoods(looseItem);
  await userEvent.click(receiveButton());
  await screen.findByText(/The result is not known/);
  return sent;
}

const receiveButton = () => screen.getByRole('button', { name: /Receive$/ });

describe('FGD-T04 finished-goods receipt screen', () => {
  it('FGD-T04 TC1 sends one production report with the variant, the quantity as a string and the unit on its parent unit', async () => {
    const { productionReport, onPosted } = renderScreen({ item: trackedItem });
    await fillGoods(trackedItem);
    await scanCode(/^Handling unit code/, 'U1');
    await scanCode(/^Parent handling unit code/, 'G1');

    await userEvent.click(receiveButton());

    expect(await screen.findByText('Finished goods received.')).toBeInTheDocument();
    expect(productionReport).toHaveBeenCalledTimes(1);
    const [command] = productionReport.mock.calls[0] ?? [];
    expect(productionReportCommandSchema.safeParse(command).success).toBe(true);
    expect(command).toMatchObject({
      sourceDocument: { code: 'JOB-0042' },
      consumed: [],
      produced: [
        {
          itemId,
          variantId,
          quantity: { value: '10', unit: 'H87' },
          toLocationId: placeId,
          status: 'available',
          handlingUnit: {
            code: 'U1',
            typeKey: packageType,
            parent: { code: 'G1', typeKey: groupType },
          },
        },
      ],
    });
    expect(command?.produced).toHaveLength(1);
    expect(onPosted).toHaveBeenCalledWith(result);
  });

  it('FGD-T04 TC2 shows no unit fields and sends no handling unit for an item not kept in units', async () => {
    const { productionReport } = renderScreen({ item: looseItem });
    await fillGoods(looseItem);

    expect(screen.queryByRole('textbox', { name: /handling unit code/i })).toBeNull();
    await userEvent.click(receiveButton());

    await screen.findByText('Finished goods received.');
    const [command] = productionReport.mock.calls[0] ?? [];
    expect(command?.produced[0]).not.toHaveProperty('handlingUnit');
    expect(command?.produced[0]?.variantId).toBeNull();
  });

  it('FGD-T04 TC3 blocks the receipt at the variant when an item with variants has none chosen', async () => {
    const { productionReport } = renderScreen({ item: trackedItem });
    await typeInto(/Production job/, 'JOB-0042');
    await findAndPickItem('ITEM-A Item A');
    await typeInto(/Quantity/, '10');
    await pick('Place', 'FG-01');
    await scanCode(/^Handling unit code/, 'U1');

    await userEvent.click(receiveButton());

    const variant = screen.getByRole('combobox', { name: 'Variant' });
    await waitFor(() => {
      expect(errorOf(variant)).toHaveTextContent('Choose a variant.');
    });
    expect(productionReport).not.toHaveBeenCalled();
  });

  it('FGD-T04 TC3 says an item with too many variants cannot be received and turns the button off', async () => {
    const { productionReport } = renderScreen({ item: unlistedVariantsItem });
    await findAndPickItem('ITEM-B Item B');

    expect(await screen.findByText(/too many variants to list here/)).toBeInTheDocument();
    expect(receiveButton()).toBeDisabled();
    expect(productionReport).not.toHaveBeenCalled();
  });

  it('FGD-T04 TC4 sends the same command on a retry, with its fields locked, and a new id after Receive more', async () => {
    let attempts = 0;
    const { productionReport } = renderScreen({
      item: looseItem,
      productionReport: () => {
        attempts += 1;
        return attempts === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(result);
      },
    });
    await fillGoods(looseItem);

    await userEvent.click(receiveButton());
    await screen.findByText(/The result is not known/);
    expect(screen.getByRole('textbox', { name: /Quantity/ })).toBeDisabled();
    await userEvent.click(receiveButton());
    await userEvent.click(await screen.findByRole('button', { name: 'Receive more' }));
    await fillGoods(looseItem);
    await userEvent.click(receiveButton());

    await waitFor(() => {
      expect(productionReport).toHaveBeenCalledTimes(3);
    });
    const [first, retry, another] = productionReport.mock.calls.map(([command]) => command);
    expect(retry).toEqual(first);
    expect(another?.commandId).not.toBe(first?.commandId);
  });

  it.each([
    { answer: 'a 504 from the gateway', lost: gatewayTimeout },
    { answer: 'a 500 with a coded body', lost: codedServerError },
  ])(
    'FGD-T04 TC4 sends the identical command on the next press after $answer',
    async ({ lost }) => {
      const { productionReport } = await sendWithLostAnswer([
        () => Promise.reject(lost()),
        () => Promise.resolve(result),
      ]);
      await userEvent.click(receiveButton());

      await screen.findByText('Finished goods received.');
      const [first, retry] = productionReport.mock.calls.map(([command]) => command);
      expect(retry).toEqual(first);
    },
  );

  it('FGD-T04 TC4 keeps the unanswered command when the retry is turned away for a sign-in', async () => {
    const { productionReport } = await sendWithLostAnswer([
      () => Promise.reject(new Error('offline')),
      () => Promise.reject(signedOut()),
      () => Promise.resolve(result),
    ]);
    await userEvent.click(receiveButton());
    await screen.findByText(/sign-in has ended, and it is not known whether this was saved/);
    expect(screen.getByRole('textbox', { name: /Quantity/ })).toBeDisabled();
    await userEvent.click(receiveButton());

    await screen.findByText('Finished goods received.');
    const [first, second, third] = productionReport.mock.calls.map(([command]) => command);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it('FGD-T04 TC4 unlocks the fields after a refusal and sends the next press as a new command', async () => {
    const { productionReport } = renderScreen({
      item: looseItem,
      productionReport: () => Promise.reject(refusal('produced.0.quantity', 'Too much.')),
    });
    await fillGoods(looseItem);

    await userEvent.click(receiveButton());
    await screen.findByText('Too much.');
    expect(screen.getByRole('textbox', { name: /Quantity/ })).toBeEnabled();
    await userEvent.click(receiveButton());

    await waitFor(() => {
      expect(productionReport).toHaveBeenCalledTimes(2);
    });
    const [first, second] = productionReport.mock.calls.map(([command]) => command);
    expect(second?.commandId).not.toBe(first?.commandId);
  });

  it('FGD-T04 TC4 keeps the business date of the first send when midnight passes before the retry', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T23:59:50.000Z'));
    try {
      const { productionReport } = await sendWithLostAnswer([
        () => Promise.reject(gatewayTimeout()),
        () => Promise.resolve(result),
      ]);
      vi.setSystemTime(new Date('2026-12-15T00:00:10.000Z'));
      await userEvent.click(receiveButton());

      await screen.findByText('Finished goods received.');
      const [first, retry] = productionReport.mock.calls.map(([command]) => command);
      expect(first?.businessDate).toBe('2026-12-14');
      expect(retry).toEqual(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it('FGD-T04 TC4 locks the fields while a send is on its way', async () => {
    let answer: (value: ProductionResult) => void = () => undefined;
    renderScreen({
      item: looseItem,
      productionReport: () =>
        new Promise<ProductionResult>((resolve) => {
          answer = resolve;
        }),
    });
    await fillGoods(looseItem);

    await userEvent.click(receiveButton());

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Quantity/ })).toBeDisabled();
    });
    expect(screen.getByRole('textbox', { name: /Production job/ })).toBeDisabled();
    answer(result);
    await screen.findByText('Finished goods received.');
  });

  it('FGD-T04 TC5 shows a refusal at the handling unit field', async () => {
    renderScreen({
      item: trackedItem,
      productionReport: () =>
        Promise.reject(
          refusal('produced.0.handlingUnit', 'Unit U1 is already inside another unit.'),
        ),
    });
    await fillGoods(trackedItem);
    await scanCode(/^Handling unit code/, 'U1');

    await userEvent.click(receiveButton());

    const box = screen
      .getByRole('textbox', { name: /^Handling unit code/ })
      .closest('div.lq-field');
    await waitFor(() => {
      expect(within(box?.parentElement ?? document.body).getByRole('alert')).toHaveTextContent(
        'Unit U1 is already inside another unit.',
      );
    });
  });

  it('FGD-T04 TC5 shows a refusal at the parent unit field', async () => {
    renderScreen({
      item: trackedItem,
      productionReport: () =>
        Promise.reject(refusal('produced.0.handlingUnit.parent', 'Parent G1 is full.')),
    });
    await fillGoods(trackedItem);
    await scanCode(/^Handling unit code/, 'U1');
    await scanCode(/^Parent handling unit code/, 'G1');

    await userEvent.click(receiveButton());

    const box = screen
      .getByRole('textbox', { name: /^Parent handling unit code/ })
      .closest('div.lq-field');
    await waitFor(() => {
      expect(within(box?.parentElement ?? document.body).getByRole('alert')).toHaveTextContent(
        'Parent G1 is full.',
      );
    });
  });

  it('FGD-T04 TC5 shows a refusal at the place field, even when its field has no line number', async () => {
    renderScreen({
      item: looseItem,
      productionReport: () =>
        Promise.reject(refusal('toLocationId', 'Place FG-01 cannot take output.')),
    });
    await fillGoods(looseItem);

    await userEvent.click(receiveButton());

    const place = screen.getByRole('combobox', { name: 'Place' });
    await waitFor(() => {
      expect(errorOf(place)).toHaveTextContent('Place FG-01 cannot take output.');
    });
  });

  it('FGD-T04 TC5 shows a refusal at a field the screen does not show in the general line', async () => {
    renderScreen({
      item: looseItem,
      productionReport: () =>
        Promise.reject(refusal('produced.0.handlingUnit', 'Item B is kept in units now.')),
    });
    await fillGoods(looseItem);

    await userEvent.click(receiveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Item B is kept in units now.');
  });

  it('FGD-T04 TC5 shows a quantity with more decimals than the unit allows at the quantity field', async () => {
    const { productionReport } = renderScreen({ item: looseItem });
    await fillGoods(looseItem);
    await userEvent.type(screen.getByRole('textbox', { name: /Quantity/ }), '.5');

    await userEvent.click(receiveButton());

    const quantity = screen.getByRole('textbox', { name: /Quantity/ });
    await waitFor(() => {
      expect(errorOf(quantity)).toHaveTextContent('This unit allows at most 0 decimal places.');
    });
    expect(productionReport).not.toHaveBeenCalled();
  });

  it('FGD-T04 TC5 accepts a quantity whose extra decimals are only zeros, as the server does', async () => {
    const { productionReport } = renderScreen({ item: looseItem });
    await fillGoods(looseItem);
    await typeInto(/Quantity/, '.0');

    await userEvent.click(receiveButton());

    await screen.findByText('Finished goods received.');
    const [command] = productionReport.mock.calls[0] ?? [];
    expect(command?.produced[0]?.quantity).toEqual({ value: '10.0', unit: 'H87' });
  });

  it.each(['abc', '10.', '0.0'])(
    'FGD-T04 TC5 asks for a number at the quantity field when "%s" is typed',
    async (typed) => {
      const { productionReport } = renderScreen({ item: looseItem });
      await fillGoods(looseItem);
      const quantity = screen.getByRole('textbox', { name: /Quantity/ });
      await userEvent.clear(quantity);
      await userEvent.type(quantity, typed);

      await userEvent.click(receiveButton());

      await waitFor(() => {
        expect(errorOf(quantity)).toHaveTextContent('Type a number above zero');
      });
      expect(productionReport).not.toHaveBeenCalled();
    },
  );

  it('FGD-T04 TC5 reports a missing item at the item field, not at the quantity', async () => {
    renderScreen({ item: looseItem });
    await typeInto(/Production job/, 'JOB-0042');
    await typeInto(/Quantity/, '10');
    await pick('Place', 'FG-01');

    await userEvent.click(receiveButton());

    const item = screen.getByRole('combobox', { name: 'Item' });
    await waitFor(() => {
      expect(errorOf(item)).toHaveTextContent('Choose an item.');
    });
    expect(errorOf(screen.getByRole('textbox', { name: /Quantity/ }))).toBeNull();
  });

  it('FGD-T04 TC5 clears the old messages of the item when another item is chosen', async () => {
    renderScreen({
      item: trackedItem,
      findItems: () => Promise.resolve([trackedItem, secondItem]),
    });
    await typeInto(/Production job/, 'JOB-0042');
    await findAndPickItem('ITEM-A Item A');
    await typeInto(/Quantity/, '10');
    await pick('Place', 'FG-01');
    await userEvent.click(receiveButton());
    const variant = screen.getByRole('combobox', { name: 'Variant' });
    await waitFor(() => {
      expect(errorOf(variant)).toHaveTextContent('Choose a variant.');
    });

    await findAndPickItem('ITEM-C Item C');

    expect(errorOf(screen.getByRole('combobox', { name: 'Variant' }))).toBeNull();
  });

  it('FGD-T04 TC6 asks for items once after the pause, with the typed text', async () => {
    const { findItems } = renderScreen({ item: looseItem });

    await userEvent.type(screen.getByRole('combobox', { name: 'Item' }), 'wid');

    await waitFor(() => {
      expect(findItems).toHaveBeenCalledTimes(1);
    });
    expect(findItems).toHaveBeenCalledWith('wid');
  });

  it('FGD-T04 TC6 keeps the chosen item listed when the search text changes', async () => {
    renderScreen({
      item: looseItem,
      findItems: (search) => Promise.resolve(search === 'ite' ? [looseItem] : []),
    });
    await findAndPickItem('ITEM-B Item B');

    await userEvent.type(screen.getByRole('combobox', { name: 'Item' }), 'zz');

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Item' })).toHaveValue('zz');
    });
    expect((await screen.findAllByTitle('ITEM-B Item B')).length).toBeGreaterThan(0);
  });

  it('FGD-T04 TC6 leaves no old items listed after a search fails', async () => {
    renderScreen({
      item: looseItem,
      findItems: (search) =>
        search === 'ite' ? Promise.resolve([looseItem]) : Promise.reject(new Error('offline')),
    });
    await userEvent.type(screen.getByRole('combobox', { name: 'Item' }), 'ite');
    await screen.findAllByTitle('ITEM-B Item B');

    await userEvent.type(screen.getByRole('combobox', { name: 'Item' }), 'zz');

    expect(await screen.findByText(/items could not be loaded/)).toBeInTheDocument();
    expect(screen.queryAllByTitle('ITEM-B Item B')).toHaveLength(0);
  });

  it('FGD-T04 TC7 shows the scanned code, replaces it on a second scan and clears it on request', async () => {
    renderScreen({ item: trackedItem });
    await findAndPickItem('ITEM-A Item A');

    await scanCode(/^Handling unit code/, 'U1');
    await scanCode(/^Handling unit code/, 'U2');
    expect(screen.getByText('Code: U2')).toBeInTheDocument();
    expect(screen.queryByText('Code: U1')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Clear Handling unit code' }));
    expect(screen.queryByText('Code: U2')).toBeNull();
  });

  it('FGD-T04 TC7 blocks the receipt at the parent code while it is typed without Enter, and sends it once entered', async () => {
    const newCommandId = vi.spyOn(crypto, 'getRandomValues');
    const { productionReport } = renderScreen({ item: trackedItem });
    await fillGoods(trackedItem);
    await scanCode(/^Handling unit code/, 'U1');
    await typeInto(/^Parent handling unit code/, 'G1');
    newCommandId.mockClear();

    await userEvent.click(receiveButton());

    expect(await codeField(/^Parent handling unit code/).findByRole('alert')).toHaveTextContent(
      '"G1" is not entered yet. Press Enter to use it, or clear the field.',
    );
    expect(productionReport).not.toHaveBeenCalled();
    expect(newCommandId).not.toHaveBeenCalled();
    newCommandId.mockRestore();

    await typeInto(/^Parent handling unit code/, '{Enter}');
    expect(codeField(/^Parent handling unit code/).queryByRole('alert')).toBeNull();
    await userEvent.click(receiveButton());

    await screen.findByText('Finished goods received.');
    const [command] = productionReport.mock.calls[0] ?? [];
    expect(command?.produced[0]?.handlingUnit).toMatchObject({
      code: 'U1',
      typeKey: packageType,
      parent: { code: 'G1', typeKey: groupType },
    });
  });

  it('FGD-T04 TC7 blocks the receipt while a second handling unit code is typed over the first without Enter', async () => {
    const { productionReport } = renderScreen({ item: trackedItem });
    await fillGoods(trackedItem);
    await scanCode(/^Handling unit code/, 'U1');
    await typeInto(/^Handling unit code/, 'U2');

    await userEvent.click(receiveButton());

    expect(await codeField(/^Handling unit code/).findByRole('alert')).toHaveTextContent(
      '"U2" is not entered yet.',
    );
    expect(productionReport).not.toHaveBeenCalled();

    await typeInto(/^Handling unit code/, '{Enter}');
    await userEvent.click(receiveButton());

    await screen.findByText('Finished goods received.');
    const [command] = productionReport.mock.calls[0] ?? [];
    expect(command?.produced[0]?.handlingUnit?.code).toBe('U2');
  });

  it.each([
    { left: 'nothing', typed: 'G1{Backspace}{Backspace}' },
    { left: 'only spaces', typed: '  ' },
  ])(
    'FGD-T04 TC7 sends the receipt when $left is left in the parent code box',
    async ({ typed }) => {
      const { productionReport } = renderScreen({ item: trackedItem });
      await fillGoods(trackedItem);
      await scanCode(/^Handling unit code/, 'U1');
      await typeInto(/^Parent handling unit code/, 'G1');
      await userEvent.click(receiveButton());
      await codeField(/^Parent handling unit code/).findByRole('alert');
      await userEvent.clear(screen.getByRole('textbox', { name: /^Parent handling unit code/ }));
      await typeInto(/^Parent handling unit code/, typed);

      await userEvent.click(receiveButton());

      await screen.findByText('Finished goods received.');
      const [command] = productionReport.mock.calls[0] ?? [];
      expect(command?.produced[0]?.handlingUnit).toMatchObject({
        code: 'U1',
        typeKey: packageType,
        parent: null,
      });
    },
  );

  it('FGD-T04 TC7 drops a code typed without Enter when another item is chosen', async () => {
    const { productionReport } = renderScreen({
      item: trackedItem,
      findItems: () => Promise.resolve([trackedItem, singleTrackedItem]),
    });
    await fillGoods(trackedItem);
    await typeInto(/^Parent handling unit code/, 'G1');

    await findAndPickItem('ITEM-D Item D');

    expect(screen.getByRole('textbox', { name: /^Parent handling unit code/ })).toHaveValue('');
    await scanCode(/^Handling unit code/, 'U9');
    await userEvent.click(receiveButton());
    await screen.findByText('Finished goods received.');
    expect(productionReport).toHaveBeenCalledTimes(1);
  });

  it('FGD-T04 TC7 sends neither the variant nor the codes of the item that was chosen before', async () => {
    const { productionReport } = renderScreen({
      item: trackedItem,
      findItems: () => Promise.resolve([trackedItem, singleTrackedItem]),
    });
    await fillGoods(trackedItem);
    await scanCode(/^Handling unit code/, 'U1');
    await scanCode(/^Parent handling unit code/, 'G1');

    await findAndPickItem('ITEM-D Item D');
    await userEvent.click(receiveButton());

    expect(await codeField(/^Handling unit code/).findByRole('alert')).toHaveTextContent(
      'Type the handling unit code.',
    );
    expect(productionReport).not.toHaveBeenCalled();

    await scanCode(/^Handling unit code/, 'U9');
    await userEvent.click(receiveButton());

    await screen.findByText('Finished goods received.');
    const [command] = productionReport.mock.calls[0] ?? [];
    expect(command?.produced[0]).toMatchObject({
      itemId: singleTrackedItem.itemId,
      variantId: null,
      handlingUnit: { code: 'U9', typeKey: packageType, parent: null },
    });
  });
});
