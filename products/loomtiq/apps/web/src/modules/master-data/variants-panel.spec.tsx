import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ItemDetail, ItemVariantDetail } from '@loomtiq/contracts';
import {
  ItemForm,
  MemoryItemApi,
  sampleDefinitions,
  sampleItem,
  sampleUnits,
  sampleVariant,
  VariantsPanel,
} from '@loomtiq/master-data/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const itemChoice = {
  code: 'attr_choice',
  from: 'item',
  valueType: 'enumerated',
  value: 'choice_1',
  unit: null,
} as const;
const ownChoice = { ...itemChoice, from: 'variant', value: 'choice_2' } as const;
const ownText = {
  code: 'attr_variant',
  from: 'variant',
  valueType: 'text',
  value: 'Own text',
  unit: null,
} as const;

/** Its class requires a choice, which the item has, and a text, which each variant must have. */
const item: ItemDetail = sampleItem(1, { itemClass: 'class_c', attributes: [itemChoice] });

function apiWith(...variants: ItemVariantDetail[]) {
  return new MemoryItemApi([item], sampleDefinitions, variants);
}

function renderPanel(api: MemoryItemApi, can = { canSave: true, canEdit: true }) {
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <VariantsPanel api={api} itemId={item.id} {...can} />
    </UiKitProvider>,
  );
}

async function rowOf(code: string) {
  return within(await screen.findByRole('row', { name: new RegExp(`^${code} `) }));
}

function type(label: RegExp, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('variants panel', () => {
  it('#1472 TC1 says in words whose value each attribute shows', async () => {
    renderPanel(
      apiWith(
        sampleVariant(1, { attributes: [ownText] }),
        sampleVariant(2, { attributes: [ownText, ownChoice] }),
      ),
    );

    const first = await rowOf('V-1');
    expect(first.getByText('Choice attribute: Choice one')).toHaveTextContent('From the item');
    expect(first.getByText('Variant attribute: Own text')).toHaveTextContent('Own value');
    const second = await rowOf('V-2');
    expect(second.getByText('Choice attribute: Choice two')).toHaveTextContent('Own value');
  });

  it('#1472 TC2 shows the refusal of a new variant under the field it misses', async () => {
    renderPanel(apiWith());
    fireEvent.click(await screen.findByRole('button', { name: 'New variant' }));
    type(/^Code/, 'V-9');
    type(/^Label/, 'Ninth');

    click('Create');

    await waitFor(() => {
      expect(
        screen.getByRole('textbox', { name: /^Variant attribute/ }),
      ).toHaveAccessibleDescription('Class "class_c" requires attribute "attr_variant".');
    });
  });

  it('#1472 adds a variant and shows it', async () => {
    renderPanel(apiWith());
    fireEvent.click(await screen.findByRole('button', { name: 'New variant' }));
    type(/^Code/, 'V-9');
    type(/^Label/, 'Ninth');
    type(/^Variant attribute/, 'Text');

    click('Create');

    expect((await rowOf('V-9')).getByText('Ninth')).toBeInTheDocument();
  });

  it('#1472 TC3 sends only the cleared value, and the row then shows that of the item', async () => {
    const api = apiWith(sampleVariant(1, { attributes: [ownText, ownChoice] }));
    const update = vi.spyOn(api, 'updateVariant');
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit V-1' }));

    click('Clear value: Choice attribute');
    click('Save');

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(
        { itemId: item.id, variantId: sampleVariant(1).id },
        expect.objectContaining({ attributes: [{ code: 'attr_choice', value: null, unit: null }] }),
      );
    });
    expect(await screen.findByText('Choice attribute: Choice one')).toHaveTextContent(
      'From the item',
    );
  });

  it('#1472 TC4 shows why a variant cannot be reactivated', async () => {
    renderPanel(apiWith(sampleVariant(1, { active: false })));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit V-1' }));

    fireEvent.click(screen.getByRole('switch', { name: 'Active' }));
    click('Save');

    expect(
      await screen.findByText(
        'Variant attribute: Class "class_c" requires attribute "attr_variant".',
      ),
    ).toBeInTheDocument();
  });

  it('#1472 TC5 shows the list without controls to who may only view', async () => {
    renderPanel(apiWith(sampleVariant(1)), { canSave: false, canEdit: false });

    expect((await rowOf('V-1')).getByText('Variant 1')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('#1472 TC6 offers only the attributes that apply to a variant', async () => {
    renderPanel(apiWith());
    fireEvent.click(await screen.findByRole('button', { name: 'New variant' }));

    expect(screen.getByRole('textbox', { name: /^Variant attribute/ })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Text attribute/ })).not.toBeInTheDocument();
  });

  it('#1472 keeps the text of the user when someone else saved the variant first', async () => {
    const api = apiWith(sampleVariant(1, { attributes: [ownText] }));
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit V-1' }));
    type(/^Label/, 'My label');
    await api.updateVariant(
      { itemId: item.id, variantId: sampleVariant(1).id },
      { label: 'Their label', sku: null, gtin: null, active: true, version: 1 },
    );

    click('Save');
    const yours = within(await screen.findByRole('complementary', { name: 'Your edits' }));
    expect(yours.getByText('My label')).toBeInTheDocument();
    click('Re-apply all');
    click('Save again');

    expect(await screen.findByRole('cell', { name: 'My label' })).toBeInTheDocument();
  });

  it('#1472 asks before it closes the drawer with unsaved changes', async () => {
    renderPanel(apiWith());
    fireEvent.click(await screen.findByRole('button', { name: 'New variant' }));
    type(/^Code/, 'V-9');

    click('Cancel');

    expect(await screen.findByText('Unsaved changes')).toBeInTheDocument();
  });

  it('#1472 reads the variants again when the drawer closes after a conflict', async () => {
    const api = apiWith(sampleVariant(1, { attributes: [ownText] }));
    renderPanel(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit V-1' }));
    type(/^Label/, 'My label');
    await api.updateVariant(
      { itemId: item.id, variantId: sampleVariant(1).id },
      { label: 'Their label', sku: null, gtin: null, active: true, version: 1 },
    );
    click('Save');
    await screen.findByRole('complementary', { name: 'Your edits' });

    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0] ?? document.body);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));

    expect(await screen.findByRole('cell', { name: 'Their label' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit V-1' })).toHaveFocus();
    });
  });

  it('#1472 keeps the fields of the item form and of the drawer apart', async () => {
    const api = apiWith(sampleVariant(1, { attributes: [ownText, ownChoice] }));
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ItemForm
          api={api}
          itemId={item.id}
          units={sampleUnits}
          canSave
          canEdit
          onSaved={() => undefined}
          onCancel={() => undefined}
        />
        <VariantsPanel api={api} itemId={item.id} canSave canEdit />
      </UiKitProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edit V-1' }));
    const drawer = within(screen.getByRole('dialog'));

    fireEvent.click(drawer.getByRole('button', { name: 'Clear value: Choice attribute' }));

    expect(drawer.getByRole('combobox', { name: 'Choice attribute' })).toHaveFocus();
  });
});
