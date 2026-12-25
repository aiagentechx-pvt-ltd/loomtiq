import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  ItemForm,
  MemoryItemApi,
  sampleDefinitions,
  sampleItem,
  sampleUnits,
  type ItemFormProps,
} from '@loomtiq/master-data/ui';
import type { ItemDetail } from '@loomtiq/contracts';
import { en, UiKitProvider } from '@loomtiq/ui/shell';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';

const HTTP_FORBIDDEN = 403;

const complete = sampleItem(1, {
  itemClass: 'class_a',
  attributes: [
    { code: 'attr_text', from: 'item', valueType: 'text', value: 'Saved text', unit: null },
    { code: 'attr_decimal', from: 'item', valueType: 'decimal', value: '2.5', unit: 'KG' },
    { code: 'attr_choice', from: 'item', valueType: 'enumerated', value: 'choice_1', unit: null },
  ],
});

function sampleApi(...items: ItemDetail[]) {
  return new MemoryItemApi(items, sampleDefinitions);
}

function renderForm(api: MemoryItemApi, props: Partial<ItemFormProps> = {}) {
  const heard = { onSaved: vi.fn(), onCancel: vi.fn(), onDirtyChange: vi.fn() };
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <ItemForm api={api} itemId={null} units={sampleUnits} canSave canEdit {...heard} {...props} />
    </UiKitProvider>,
  );
  return heard;
}

function type(label: RegExp | string, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
}

async function choose(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByTitle(option));
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('item form', () => {
  it('#1471 TC1 marks and lists the attributes the chosen class requires', async () => {
    renderForm(sampleApi());
    expect(await screen.findByRole('textbox', { name: 'Text attribute' })).not.toBeRequired();

    await choose('Class', 'Class A');

    expect(screen.getByRole('textbox', { name: /^Text attribute/ })).toBeRequired();
    expect(screen.getByRole('textbox', { name: /^Decimal attribute/ })).toBeRequired();
    expect(screen.getByRole('combobox', { name: 'Choice attribute' })).not.toBeRequired();
    expect(
      screen.getByText('Needed for this class: Text attribute, Decimal attribute'),
    ).toBeInTheDocument();
  });

  it('#1471 TC2 shows every refused missing attribute under its field', async () => {
    renderForm(sampleApi());
    await screen.findByRole('textbox', { name: /^Code/ });
    type(/^Code/, 'NEW-1');
    type(/^Name/, 'New item');
    await choose('Base unit', 'KG');
    await choose('Class', 'Class A');

    click('Save');

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /^Text attribute/ })).toHaveAccessibleDescription(
        'Class "class_a" requires attribute "attr_text".',
      );
    });
    expect(screen.getByRole('textbox', { name: /^Decimal attribute/ })).toHaveAccessibleDescription(
      'Class "class_a" requires attribute "attr_decimal".',
    );
  });

  it('#1471 TC3 keeps a decimal as typed, shows its unit and refuses a letter', async () => {
    const api = sampleApi(complete);
    const update = vi.spyOn(api, 'update');
    renderForm(api, { itemId: complete.id });
    const decimal = await screen.findByRole('textbox', { name: /^Decimal attribute/ });
    expect(decimal.parentElement).toHaveTextContent('KG');

    type(/^Decimal attribute/, '1x');
    click('Save');
    await waitFor(() => {
      expect(decimal).toHaveAccessibleDescription('A value with a unit is a decimal number.');
    });
    expect(decimal).toHaveValue('1x');
    expect(update).not.toHaveBeenCalled();

    type(/^Decimal attribute/, '0.10');
    // Without a browser the spinner's closing motion never ends, so it is still part of the name.
    fireEvent.click(screen.getByRole('button', { name: /Save$/ }));
    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(
        complete.id,
        expect.objectContaining({
          attributes: [{ code: 'attr_decimal', value: '0.10', unit: 'KG' }],
        }),
      );
    });
  });

  it('#1471 TC4 lets only a new item set its base unit, decimals and rounding', async () => {
    renderForm(sampleApi());
    await screen.findByRole('textbox', { name: /^Code/ });
    for (const field of ['Base unit', 'Rounding']) {
      expect(screen.getByRole('combobox', { name: field })).toBeEnabled();
    }
    expect(screen.getByRole('spinbutton', { name: /^Decimals/ })).toBeEnabled();
  });

  it('#1471 TC4 shows the base unit, decimals and rounding of a saved item as fixed', async () => {
    renderForm(sampleApi(complete), { itemId: complete.id });

    expect(
      within(await screen.findByRole('group', { name: 'Base unit' })).getByText('KG'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Decimals' })).getByText('3'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Rounding' })).getByText('Half up'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Base unit' })).not.toBeInTheDocument();
  });

  it('#1471 TC5 keeps the text of the user when someone else saved first', async () => {
    const api = sampleApi(complete);
    const { onSaved } = renderForm(api, { itemId: complete.id });
    await screen.findByRole('textbox', { name: /^Name/ });
    type(/^Name/, 'My name');
    type(/^Text attribute/, 'My text');
    await api.update(complete.id, { name: 'Their name', active: true, version: 1 });

    click('Save');

    expect(
      await screen.findByText(/^Your save was not applied\. Updated by Sample user/),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('Their name');
    const yours = within(screen.getByRole('complementary', { name: 'Your edits' }));
    expect(yours.getByText('My name')).toBeInTheDocument();
    expect(yours.getByText('My text')).toBeInTheDocument();

    click('Re-apply all');
    click('Save again');

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'My name', version: 3 }),
      );
    });
  });

  it('#1471 TC6 asks before it leaves unsaved changes', async () => {
    const { onCancel, onDirtyChange } = renderForm(sampleApi(complete), { itemId: complete.id });
    await screen.findByRole('textbox', { name: /^Name/ });
    type(/^Name/, 'Changed');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    click('Cancel');
    const dialog = await screen.findByRole('dialog', { name: 'Unsaved changes' });
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('#1471 TC6 leaves at once when nothing changed', async () => {
    const { onCancel } = renderForm(sampleApi(complete), { itemId: complete.id });
    await screen.findByRole('textbox', { name: /^Name/ });

    click('Cancel');

    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('#1471 TC6 sends null for a cleared attribute, and nothing for the others', async () => {
    const api = sampleApi(complete);
    const update = vi.spyOn(api, 'update');
    renderForm(api, { itemId: complete.id });
    await screen.findByRole('textbox', { name: /^Name/ });

    click('Clear value: Choice attribute');
    click('Save');

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(
        complete.id,
        expect.objectContaining({ attributes: [{ code: 'attr_choice', value: null, unit: null }] }),
      );
    });
  });

  it('#1471 TC7 flags what an incomplete item misses', async () => {
    const incomplete = sampleItem(2, { itemClass: 'class_a' });
    renderForm(sampleApi(incomplete), { itemId: incomplete.id });

    expect(
      await screen.findByText('Needed for this class: Text attribute, Decimal attribute'),
    ).toBeInTheDocument();
  });

  it('#1471 TC6 goes to the page the user asked for once the running save has ended', async () => {
    const api = sampleApi(complete);
    const heard = { onSaved: vi.fn(), onLeavingStay: vi.fn(), onLeavingLeave: vi.fn() };
    const page = (leaving: boolean) => (
      <UiKitProvider timeZone="Asia/Kolkata">
        <ItemForm
          api={api}
          itemId={complete.id}
          units={sampleUnits}
          canSave
          canEdit
          onCancel={() => undefined}
          leaving={leaving}
          {...heard}
        />
      </UiKitProvider>
    );
    const { rerender } = render(page(false));
    await screen.findByRole('textbox', { name: /^Name/ });
    type(/^Name/, 'Changed');
    rerender(page(true));
    const dialog = await screen.findByRole('dialog', { name: 'Unsaved changes' });

    const save = within(dialog).getByRole('button', { name: 'Save' });
    fireEvent.click(save);
    fireEvent.click(save);

    await waitFor(() => {
      expect(heard.onLeavingLeave).toHaveBeenCalledOnce();
    });
    expect(heard.onLeavingStay).not.toHaveBeenCalled();
    expect(heard.onSaved).not.toHaveBeenCalled();
  });

  it('#1471 creates an item with its class and values', async () => {
    const api = sampleApi();
    const create = vi.spyOn(api, 'create');
    const { onSaved } = renderForm(api);
    await screen.findByRole('textbox', { name: /^Code/ });
    type(/^Code/, 'NEW-1');
    type(/^Name/, 'New item');
    await choose('Base unit', 'KG');
    await choose('Class', 'Class B');
    await choose('Yes or no attribute', 'No');

    click('Save');

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ code: 'NEW-1' }));
    });
    expect(create).toHaveBeenCalledWith({
      code: 'NEW-1',
      name: 'New item',
      baseUnitId: sampleUnits[0]?.id,
      baseDecimals: 0,
      roundMode: 'half-up',
      itemClass: 'class_b',
      attributes: [{ code: 'attr_boolean', value: false, unit: null }],
    });
  });

  it('#1735 TC1 TC2 locks a new item while it is saved, and gives it back when it is refused', async () => {
    const api = sampleApi();
    let refuse: () => void = () => undefined;
    vi.spyOn(api, 'create').mockReturnValue(
      new Promise((resolve) => {
        refuse = () => {
          resolve({ ok: false, failure: { code: 'WRITE-001', message: 'Not saved' } });
        };
      }),
    );
    renderForm(api);
    const name = await screen.findByRole('textbox', { name: /^Name/ });
    type(/^Name/, 'New item');
    type(/^Code/, 'NEW-1');
    await choose('Base unit', 'KG');

    click('Save');

    await waitFor(() => {
      expect(name).toHaveAttribute('readonly');
    });
    expect(screen.queryByText(en['form.readOnly'])).toBeNull();
    refuse();
    expect(await screen.findByText('Not saved')).toBeInTheDocument();
    expect(name).not.toHaveAttribute('readonly');
    expect(name).toHaveValue('New item');
  });

  it('#1471 only shows the item to who may not edit', async () => {
    renderForm(sampleApi(complete), { itemId: complete.id, canEdit: false });

    expect(await screen.findByRole('textbox', { name: /^Name/ })).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Clear value/ })).not.toBeInTheDocument();
  });

  it('#1471 shows why the server turned a save away', async () => {
    const api = sampleApi(complete);
    vi.spyOn(api, 'update').mockRejectedValueOnce(
      new CommandNotJudgedError(HTTP_FORBIDDEN, 'You may not edit items.'),
    );
    renderForm(api, { itemId: complete.id });
    await screen.findByRole('textbox', { name: /^Name/ });
    type(/^Name/, 'Changed');

    click('Save');

    expect(await screen.findByText('You may not edit items.')).toBeInTheDocument();
  });

  it('#1471 says that the item may be saved when the server gave no answer', async () => {
    const api = sampleApi(complete);
    vi.spyOn(api, 'update').mockRejectedValueOnce(new Error('No answer.'));
    const { onSaved } = renderForm(api, { itemId: complete.id });
    await screen.findByRole('textbox', { name: /^Name/ });
    type(/^Name/, 'Changed');

    click('Save');

    expect(await screen.findByText(/may or may not be saved/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('Changed');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('#1471 shows no class field when the pack has no classes', async () => {
    const api = new MemoryItemApi([], { classes: [], attributes: [] });
    renderForm(api);
    await screen.findByRole('textbox', { name: /^Code/ });

    expect(screen.queryByRole('combobox', { name: 'Class' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Attributes' })).not.toBeInTheDocument();
  });
});
