import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import type { Recipe } from '@loomtiq/contracts';
import { WriteErrorCode } from '@loomtiq/write/envelope';
import {
  MemoryProductionApi,
  NewRecipeScreen,
  productionSampleIds,
  RecipeScreen,
  sampleRecipes,
  type ProductionApi,
} from '@loomtiq/production/ui';
import {
  findSampleItems,
  loadSampleUnits,
  productionApiWith,
  productionGrants,
  renderInKit,
} from './production-fixtures';

const writeGrants = productionGrants('recipe', 'view', 'save');
const approveGrants = productionGrants('recipe', 'view', 'approve');
const writing = { findItems: findSampleItems, loadUnits: loadSampleUnits };

const kitItem = { id: productionSampleIds.kitItem, code: 'KIT-01', name: 'Starter kit' };

/** The sample recipes with the kit, which has variants, as every material. */
const [, recipeOfKits = null] = sampleRecipes.map((recipe): Recipe => ({
  ...recipe,
  versions: recipe.versions.map((version) =>
    version.basis === 'by_quantity'
      ? { ...version, lines: version.lines.map((line) => ({ ...line, item: kitItem })) }
      : version,
  ),
}));

type SaveRecipeVersion = ProductionApi['saveRecipeVersion'];

const memorySave = () =>
  vi.fn<SaveRecipeVersion>((command) => new MemoryProductionApi().saveRecipeVersion(command));

function showNewRecipe(options: { save?: SaveRecipeVersion; colorScheme?: 'light' | 'dark' } = {}) {
  const onSaved = vi.fn();
  const onNavigate = vi.fn();
  const { container } = renderInKit(
    <NewRecipeScreen
      {...writing}
      api={{ saveRecipeVersion: options.save ?? memorySave() }}
      grants={writeGrants}
      listHref="/production/recipes"
      onNavigate={onNavigate}
      onSaved={onSaved}
    />,
    options.colorScheme,
  );
  return { container, onSaved, onNavigate };
}

function showRecipe(options: {
  recipeId?: string;
  personId?: string;
  grants?: typeof writeGrants;
  api?: Partial<ProductionApi>;
}) {
  return renderInKit(
    <RecipeScreen
      api={productionApiWith(options.api)}
      grants={options.grants ?? writeGrants}
      personId={options.personId ?? productionSampleIds.author}
      writing={writing}
      recipeId={options.recipeId ?? productionSampleIds.mixRecipe}
      listHref="/production/recipes"
      onCrumb={vi.fn()}
    />,
  );
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function choose(label: string, optionName: string) {
  const picker = screen.getByRole('combobox', { name: label });
  fireEvent.mouseDown(picker);
  // Lists opened before stay in the page. The newest one comes last.
  const found = await screen.findAllByTitle(optionName);
  fireEvent.click(found[found.length - 1] ?? picker);
}

const saveButton = () => screen.getByRole('button', { name: /Save draft$/ });

/** Waits for the first search of the pickers and for the units. */
const formIsReady = () => act(async () => Promise.resolve());

/** Writes over the draft of the sample recipe by percentage, which is complete. */
async function openDraft(api: Partial<ProductionApi> = {}) {
  showRecipe({ api });
  fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
  await formIsReady();
}

/** The version by quantity of the sample kit, copied to a new version. */
async function openVersionByQuantity(api: Partial<ProductionApi> = {}) {
  showRecipe({ recipeId: productionSampleIds.kitRecipe, api });
  fireEvent.click(await screen.findByRole('button', { name: 'New version' }));
  await formIsReady();
}

describe('recipe version form, by percentage', () => {
  it('#1520 TC1 shows the running sum while the percentages are typed', async () => {
    showNewRecipe();
    await formIsReady();
    type('Percentage, material 1', '62.5');
    fireEvent.click(screen.getByRole('button', { name: 'Add material' }));
    type('Percentage, material 2', '37.4');
    expect(screen.getByText('Sum: 99.9%')).toBeInTheDocument();
  });

  it('#1520 TC1 keeps save turned off, with the reason, until the sum is exactly 100', async () => {
    await openDraft();
    type('Percentage, material 2', '37.4');
    expect(saveButton()).toBeDisabled();
    expect(screen.getByText('The percentages must add up to exactly 100.')).toBeInTheDocument();
    type('Percentage, material 2', '37.5');
    expect(saveButton()).toBeEnabled();
  });

  it('#1520 TC3 saves the one line that takes the rounding difference', async () => {
    const save = memorySave();
    await openDraft({ saveRecipeVersion: save });
    fireEvent.click(screen.getByLabelText('Takes the rounding difference, material 2'));
    fireEvent.click(screen.getByLabelText('Takes the rounding difference, material 1'));
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(save).toHaveBeenCalledOnce();
    });
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      basis: 'by_percentage',
      lines: [{ balance: true }, { balance: false }],
    });
  });

  it('#1520 TC3 refuses a second line that takes the rounding difference', async () => {
    const save = memorySave();
    await openDraft({ saveRecipeVersion: save });
    fireEvent.click(screen.getByLabelText('Takes the rounding difference, material 1'));
    fireEvent.click(saveButton());
    expect(
      await screen.findByText('Only one material can take the rounding difference.'),
    ).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('starts a new material in the stage of the one before it', async () => {
    await openDraft();
    fireEvent.click(screen.getByRole('button', { name: 'Add material' }));
    expect(screen.getByLabelText('Stage, material 3')).toHaveValue('Second mix');
  });
});

describe('recipe version form, by quantity', () => {
  it('#1520 TC2 asks for the base batch only when the recipe is by quantity', async () => {
    showNewRecipe();
    await formIsReady();
    expect(screen.queryByLabelText(/^Batch the quantities are for/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('By quantity'));
    expect(screen.getByLabelText(/^Batch the quantities are for/)).toBeInTheDocument();
  });

  it('clears an expected quantity when the recipe turns to percentages', async () => {
    await openVersionByQuantity();
    fireEvent.click(screen.getByLabelText('By percentage'));
    expect(screen.getByLabelText('Expected, output 1')).toHaveValue('');
  });

  it('offers the variants of a material that was saved without one', async () => {
    showRecipe({ api: { recipe: () => Promise.resolve(recipeOfKits) } });
    fireEvent.click(await screen.findByRole('button', { name: 'New version' }));
    expect(
      await screen.findByRole('combobox', { name: 'Variant, material 1' }),
    ).toBeInTheDocument();
  });

  it('#1520 TC3 offers no rounding difference', async () => {
    await openVersionByQuantity();
    expect(screen.queryByLabelText(/Takes the rounding difference/)).not.toBeInTheDocument();
  });

  it('#1520 TC3 refuses a link attribute without its rule', async () => {
    const save = memorySave();
    await openVersionByQuantity({ saveRecipeVersion: save });
    type('Lot attribute that links the units, material 1', 'solid_share');
    fireEvent.click(saveButton());
    expect(
      await screen.findByText('Choose both the lot attribute and the rule, or neither.'),
    ).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('#1520 TC3 saves a link attribute with its rule', async () => {
    const save = memorySave();
    await openVersionByQuantity({ saveRecipeVersion: save });
    type('Lot attribute that links the units, material 1', 'solid_share');
    await choose('Rule, material 1', 'Multiply');
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(save).toHaveBeenCalledOnce();
    });
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      recipe: { kind: 'existing', recipeId: productionSampleIds.kitRecipe, draft: null },
      basis: 'by_quantity',
      baseBatch: { value: '1', unit: 'H87' },
      lines: [{ linkAttributeKey: 'solid_share', linkRule: 'multiply' }, { linkRule: null }],
    });
  });
});

const refuseAsChanged = () =>
  Promise.resolve({
    ok: false as const,
    failure: { code: 'conflict', message: 'The version was changed meanwhile.' },
  });

describe('publishing and retiring a version', () => {
  const publish = () => screen.queryByRole('button', { name: /^Publish/ });

  it('#1520 TC4 shows publish only to a person who may approve', async () => {
    showRecipe({ personId: productionSampleIds.otherAuthor });
    await screen.findByRole('button', { name: 'New version' });
    expect(publish()).not.toBeInTheDocument();
  });

  it('#1520 TC4 keeps publish turned off for the author, with the reason in words', async () => {
    showRecipe({ grants: approveGrants });
    await screen.findByRole('heading', { name: 'Version 2' });
    expect(publish()).toBeDisabled();
    expect(
      screen.getByText('You wrote this version, so someone else has to publish it.'),
    ).toBeInTheDocument();
  });

  it('#1520 TC4 publishes the version of someone else once it is confirmed', async () => {
    showRecipe({ grants: approveGrants, personId: productionSampleIds.otherAuthor });
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish version 2' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('button', { name: 'Retire' })).toBeInTheDocument();
  });

  it('#1520 TC4 keeps a refused publish in the dialog with its reason', async () => {
    showRecipe({
      grants: approveGrants,
      personId: productionSampleIds.otherAuthor,
      api: {
        publishRecipeVersion: refuseAsChanged,
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish version 2' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(
      await within(dialog).findByText(/The version was changed meanwhile/),
    ).toBeInTheDocument();
  });

  it('reads the recipe again when a refused publish is closed', async () => {
    const memory = new MemoryProductionApi(sampleRecipes);
    const recipe = vi.fn<ProductionApi['recipe']>((recipeId) => memory.recipe(recipeId));
    showRecipe({
      grants: approveGrants,
      personId: productionSampleIds.otherAuthor,
      api: { recipe, publishRecipeVersion: refuseAsChanged },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish version 2' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await within(dialog).findByText(/The version was changed meanwhile/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Leave as it is' }));
    await waitFor(() => {
      expect(recipe).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps showing the version that was retired', async () => {
    showRecipe({ grants: approveGrants });
    fireEvent.click(await screen.findByRole('button', { name: 'Version 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retire' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retire version 1' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retire' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('heading', { name: 'Version 1' })).toBeInTheDocument();
  });

  it('offers to change a draft only to its author', async () => {
    showRecipe({ personId: productionSampleIds.otherAuthor });
    await screen.findByRole('button', { name: 'New version' });
    expect(screen.queryByRole('button', { name: 'Edit draft' })).not.toBeInTheDocument();
  });
});

describe('saving a recipe version', () => {
  it('#1520 TC5 shows what the API refused at the fields it names, and keeps what was typed', async () => {
    await openDraft({
      saveRecipeVersion: () =>
        Promise.resolve({
          ok: false,
          failure: {
            code: WriteErrorCode.invalid,
            message: 'x',
            fields: [{ field: 'lines.1.itemId', message: 'This item is not active.' }],
          },
        }),
    });
    type('Stage, material 1', 'Slow mix');
    fireEvent.click(saveButton());
    expect(await screen.findByText('This item is not active.')).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Item, material 2' }).getAttribute('aria-invalid'),
    ).toBe('true');
    expect(screen.getByLabelText('Stage, material 1')).toHaveValue('Slow mix');
  });

  it('#1520 TC5 shows at the main output what the API refused about it', async () => {
    await openDraft({
      saveRecipeVersion: () =>
        Promise.resolve({
          ok: false,
          failure: {
            code: WriteErrorCode.invalid,
            message: 'x',
            fields: [{ field: 'outputs.0', message: 'The unit does not fit the batch.' }],
          },
        }),
    });
    fireEvent.click(saveButton());
    const outputs = screen.getByRole('table', { name: 'Outputs' });
    expect(
      await within(outputs).findByText('The unit does not fit the batch.'),
    ).toBeInTheDocument();
  });

  it('cannot be left while the answer to a save is lost', async () => {
    await openDraft({ saveRecipeVersion: () => Promise.reject(new Error('offline')) });
    fireEvent.click(saveButton());
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('sends the same command again after an answer that was lost', async () => {
    const save = memorySave().mockRejectedValueOnce(new Error('offline'));
    await openDraft({ saveRecipeVersion: save });
    fireEvent.click(saveButton());
    await screen.findByRole('alert');
    await waitFor(() => {
      expect(saveButton()).not.toHaveAttribute('aria-busy', 'true');
    });
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(2);
    });
    expect(save.mock.calls[1]?.[0]).toEqual(save.mock.calls[0]?.[0]);
  });

  it('writes a new recipe for the chosen item in its own unit', async () => {
    const save = memorySave();
    const { onSaved } = showNewRecipe({ save });
    await formIsReady();
    await choose('Output item', 'MIX-10 Base mix');
    await choose('Item, material 1', 'POW-01 Fine powder');
    type('Percentage, material 1', '100');
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledOnce();
    });
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      recipe: { kind: 'new', outputItemId: productionSampleIds.mixItem, outputVariantId: null },
      batchUnit: 'KGM',
      outputs: [{ role: 'main', itemId: productionSampleIds.mixItem }],
    });
  });

  it('asks before typed work is thrown away', async () => {
    const { onNavigate } = showNewRecipe();
    await formIsReady();
    type('Stage, material 1', 'First mix');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it.each(['light', 'dark'] as const)(
    '#1520 TC6 has no accessibility fault in %s',
    async (colorScheme) => {
      const { container } = showNewRecipe({ colorScheme });
      await formIsReady();
      const { violations } = await axe.run(container, { resultTypes: ['violations'] });
      expect(violations).toEqual([]);
    },
  );
});
