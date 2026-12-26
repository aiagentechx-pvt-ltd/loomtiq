import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { productionOrderErrors } from '@loomtiq/contracts';
import {
  NewOrderScreen,
  OrderListScreen,
  OrderScreen,
  productionOrderSampleIds,
  productionSampleIds,
  type ProductionApi,
} from '@loomtiq/production/ui';
import {
  choose,
  expectNoViolations,
  findSampleItems,
  findSamplePlaces,
  formIsReady,
  loadSampleUnits,
  productionApiWith,
  productionGrants,
  renderInKit,
  rowsOf,
  type,
} from './production-fixtures';

const writing = {
  findItems: findSampleItems,
  loadUnits: loadSampleUnits,
  findPlaces: findSamplePlaces,
};
const viewGrants = productionGrants('order', 'view');
/** A person who drafts orders also sees the recipes. */
const draftGrants = [
  ...productionGrants('order', 'view', 'save'),
  ...productionGrants('recipe', 'view'),
];

function showList(grants = viewGrants, onNew = vi.fn()) {
  renderInKit(
    <OrderListScreen api={productionApiWith()} grants={grants} onOpen={vi.fn()} onNew={onNew} />,
  );
}

function showOrder(options: {
  orderId?: string;
  grants?: typeof viewGrants;
  api?: Partial<ProductionApi>;
}) {
  return renderInKit(
    <OrderScreen
      api={productionApiWith(options.api)}
      grants={options.grants ?? viewGrants}
      writing={writing}
      orderId={options.orderId ?? productionOrderSampleIds.draft}
      listHref="/production/orders"
      onCrumb={vi.fn()}
    />,
  );
}

function showNewOrder(api: Partial<ProductionApi> = {}) {
  const onSaved = vi.fn();
  const { container } = renderInKit(
    <NewOrderScreen
      {...writing}
      api={productionApiWith(api)}
      grants={draftGrants}
      listHref="/production/orders"
      onNavigate={vi.fn()}
      onSaved={onSaved}
    />,
  );
  return { container, onSaved };
}

const saveButton = () => screen.getByRole('button', { name: /Save draft$/ });
const orderTable = () => screen.findByRole('table', { name: 'Production orders' });

describe('the list of production orders', () => {
  it('#1521 TC1 shows number, item, quantity, status in words and needed-by', async () => {
    showList();

    expect(rowsOf(await orderTable())).toEqual([
      'Not numbered yet | MIX-10 Base mix | 250 kg | Draft | 15 Jan 2027',
      'PRO-0041 | MIX-10 Base mix | 250 kg | Released | 15 Jan 2027',
      'PRO-0040 | MIX-10 Base mix | 250 kg | In progress | 15 Jan 2027',
    ]);
  });

  it('#1521 TC1 shows only the orders in the chosen status', async () => {
    showList();
    await orderTable();
    await choose('Status', 'Released');

    await waitFor(async () => {
      expect(rowsOf(await orderTable())).toHaveLength(1);
    });
    expect(screen.getByRole('button', { name: 'PRO-0041' })).toBeInTheDocument();
  });

  it('#1521 TC5 offers a new order only to a person who may draft one', async () => {
    showList();
    await orderTable();
    expect(screen.queryByRole('button', { name: 'New order' })).not.toBeInTheDocument();
  });

  it('#1521 TC5 opens the form from the list', async () => {
    const onNew = vi.fn();
    showList(draftGrants, onNew);
    fireEvent.click(await screen.findByRole('button', { name: 'New order' }));
    expect(onNew).toHaveBeenCalledOnce();
  });

  it('#1521 TC5 shows no order without the view permission', () => {
    showList(productionGrants('recipe', 'view'));
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });
});

describe('the form of a production order', () => {
  it('#1521 TC2 offers only the published version of the chosen item', async () => {
    showNewOrder();
    await formIsReady();
    await choose('Item to make', 'MIX-10 Base mix');
    await choose('Recipe version', 'Version 1');

    expect(screen.queryByTitle('Version 2')).not.toBeInTheDocument();
  });

  it('#1521 TC2 says that an item without a published version cannot be ordered', async () => {
    showNewOrder();
    await formIsReady();
    await choose('Item to make', 'KIT-01 Starter kit');

    expect(await screen.findByText(/has no published recipe version/)).toBeInTheDocument();
  });

  it('saves the draft with the one version there is', async () => {
    // The picker opens on the month of today.
    const neededBy = `${new Date().toISOString().slice(0, 8)}15`;
    const saveOrder = vi.fn<ProductionApi['saveOrder']>((command) =>
      productionApiWith().saveOrder(command),
    );
    const { onSaved } = showNewOrder({ saveOrder });
    await formIsReady();
    await choose('Item to make', 'MIX-10 Base mix');
    await choose('Production place', 'MIX-A');
    type(/^Quantity to make/, '250');
    await userEvent.click(screen.getByLabelText(/^Needed by/));
    fireEvent.click(await screen.findByTitle(neededBy));
    fireEvent.click(saveButton());

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledOnce();
    });
    expect(saveOrder.mock.calls[0]?.[0]).toMatchObject({
      draft: null,
      itemId: productionSampleIds.mixItem,
      quantity: { value: '250', unit: 'KGM' },
      neededBy,
      recipeVersionId: productionSampleIds.mixPublishedVersion,
      packedOutputs: [],
    });
  });

  it('marks what is missing and sends nothing', async () => {
    const saveOrder = vi.fn<ProductionApi['saveOrder']>();
    showNewOrder({ saveOrder });
    await formIsReady();
    fireEvent.click(saveButton());

    expect(await screen.findByText('Correct the fields marked below.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Item to make' })).toBeInvalid();
    expect(saveOrder).not.toHaveBeenCalled();
  });

  it('asks for a version when the one of the draft was retired', async () => {
    const recipe = await productionApiWith().recipe(productionSampleIds.mixRecipe);
    const otherVersion = recipe && {
      ...recipe,
      versions: recipe.versions.map((version) => ({
        ...version,
        status: version.versionNumber === 2 ? ('published' as const) : ('retired' as const),
      })),
    };
    showOrder({ grants: draftGrants, api: { recipe: () => Promise.resolve(otherVersion) } });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    await formIsReady();
    fireEvent.click(saveButton());

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Recipe version' })).toBeInvalid();
    });
  });

  it('drops the problems of the rows when a row is removed', async () => {
    showOrder({ grants: draftGrants });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    await formIsReady();
    fireEvent.click(screen.getByRole('button', { name: 'Add packed item' }));
    type('Pieces, packed item 1', '1.5');
    fireEvent.click(saveButton());
    await screen.findByText('Enter a whole number of pieces above zero.');
    fireEvent.click(screen.getByRole('button', { name: 'Remove packed item 1' }));

    expect(screen.getByLabelText('Pieces, packed item 1')).not.toBeInvalid();
  });

  it('refuses a part of a packed piece', async () => {
    showOrder({ grants: draftGrants });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    await formIsReady();
    type('Pieces, packed item 1', '1.5');
    fireEvent.click(saveButton());

    expect(
      await screen.findByText('Enter a whole number of pieces above zero.'),
    ).toBeInTheDocument();
  });

  it('shows a refusal at the field the API names', async () => {
    const { code, message } = productionOrderErrors.quantityUnitMismatch;
    showOrder({
      grants: draftGrants,
      api: {
        saveOrder: () =>
          Promise.resolve({
            ok: false,
            failure: { code, message, fields: [{ field: 'quantity.unit', message }] },
          }),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    await formIsReady();
    fireEvent.click(saveButton());

    expect(
      await screen.findByText(/The recipe is stated in another kind of unit/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^Quantity to make/)).toBeInvalid();
  });
});

describe('a draft and a released order', () => {
  it('#1521 TC3 previews the lines of a draft with exact and rounded figures', async () => {
    showOrder({});

    expect(rowsOf(await screen.findByRole('table', { name: 'Materials' }))[0]).toBe(
      '1 | POW-01 Fine powder | First mix | 166.66666666666667 kg | 166.667 kg | 165 kg | 170.833 kg',
    );
    expect(
      screen.getByText('Rounding difference of -0.00033333333333 kg, taken by line 1'),
    ).toBeInTheDocument();
  });

  it('says that a rounding difference that fits no line stops the release', async () => {
    const draft = await productionApiWith().order(productionOrderSampleIds.draft);
    showOrder({ api: { order: () => Promise.resolve(draft && { ...draft, lines: [] }) } });

    expect(await screen.findByText(/does not fit line 1/)).toBeInTheDocument();
  });

  it('#1521 TC4 shows no number on a draft', async () => {
    showOrder({});
    expect(
      await screen.findByRole('heading', { name: 'Draft production order' }),
    ).toBeInTheDocument();
  });

  it('does not call an order a draft that was cancelled before its release', async () => {
    const draft = await productionApiWith().order(productionOrderSampleIds.draft);
    showOrder({
      api: { order: () => Promise.resolve(draft && { ...draft, status: 'cancelled' }) },
    });
    expect(await screen.findByRole('heading', { name: 'Production order' })).toBeInTheDocument();
  });

  it('#1521 TC4 shows the number of a released order', async () => {
    showOrder({ orderId: productionOrderSampleIds.released });
    expect(
      await screen.findByRole('heading', { name: 'Production order PRO-0041' }),
    ).toBeInTheDocument();
  });

  it('#1521 TC5 shows neither edit nor release to a person who may only look', async () => {
    showOrder({});
    await screen.findByRole('table', { name: 'Materials' });
    expect(screen.queryByRole('button', { name: 'Edit draft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
  });

  it('#1521 TC5 releases a draft for a person who may approve, once it is confirmed', async () => {
    showOrder({ grants: productionGrants('order', 'view', 'approve') });
    fireEvent.click(await screen.findByRole('button', { name: 'Release' }));
    const dialog = await screen.findByRole('dialog', { name: 'Release this order' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Release' }));

    expect(
      await screen.findByRole('heading', { name: 'Production order PRO-0099' }),
    ).toBeInTheDocument();
  });
});

describe('the order screens for everyone', () => {
  it('have no accessibility fault', async () => {
    const { container } = showNewOrder();
    await formIsReady();
    await expectNoViolations(container);
  });

  it('have no accessibility fault on a draft', async () => {
    const { container } = showOrder({
      grants: [...draftGrants, ...productionGrants('order', 'approve')],
    });
    await screen.findByRole('table', { name: 'Materials' });
    await expectNoViolations(container);
  });
});
