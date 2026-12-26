import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import {
  MemoryProductionApi,
  productionSampleIds,
  RecipeListScreen,
  RecipeScreen,
  sampleRecipes,
  type ProductionApi,
} from '@loomtiq/production/ui';
import {
  findSampleItems,
  productionApiWith,
  productionGrants,
  renderInKit,
} from './production-fixtures';

const viewGrants = productionGrants('recipe', 'view');

function showList(
  api: Pick<ProductionApi, 'recipes'> = new MemoryProductionApi(sampleRecipes),
  options: { grants?: typeof viewGrants; onOpen?: (recipeId: string) => void } = {},
) {
  return renderInKit(
    <RecipeListScreen
      api={api}
      grants={options.grants ?? viewGrants}
      findItems={findSampleItems}
      onOpen={options.onOpen ?? vi.fn()}
    />,
  );
}

function showRecipe(
  recipeId: string = productionSampleIds.mixRecipe,
  replaced: Partial<ProductionApi> = {},
  grants = viewGrants,
) {
  return renderInKit(
    <RecipeScreen
      api={productionApiWith(replaced)}
      grants={grants}
      personId={productionSampleIds.author}
      recipeId={recipeId}
      listHref="/production/recipes"
      onCrumb={vi.fn()}
    />,
  );
}

const recipeTable = () => screen.findByRole('table', { name: 'Recipes' });

function rowsOf(table: HTMLElement): string[] {
  const [, ...rows] = within(table).getAllByRole('row');
  return rows.map((row) =>
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent)
      .join(' | '),
  );
}

async function expectNoViolations(container: HTMLElement) {
  const { violations } = await axe.run(container, { resultTypes: ['violations'] });
  expect(violations).toEqual([]);
}

async function choose(name: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name }));
  fireEvent.click(await screen.findByTitle(option));
}

describe('the list of recipes', () => {
  it('#1519 TC1 shows the output item, the published version and the newest one with its status', async () => {
    showList();

    expect(rowsOf(await recipeTable())).toEqual([
      'MIX-10 Base mix | Version 1 | Version 2 Draft',
      'KIT-01 Starter kit, Large | None published | Version 1 Draft',
    ]);
  });

  it('#1519 TC1 filters by status, and says when nothing matches', async () => {
    showList();
    await recipeTable();

    await choose('Has a version that is', 'Published');
    await waitFor(async () => {
      expect(rowsOf(await recipeTable())).toHaveLength(1);
    });

    await choose('Has a version that is', 'Retired');
    expect(await screen.findByText('No recipe matches these filters.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(rowsOf(await recipeTable())).toHaveLength(2);
  });

  it('#1519 TC1 filters by an output item found by typing, and Enter takes the match', async () => {
    showList();
    await recipeTable();
    const box = screen.getByRole('combobox', { name: 'Output item' });

    fireEvent.mouseDown(box);
    expect(await screen.findByTitle('MIX-10 Base mix')).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'starter' } });
    await waitFor(() => {
      expect(screen.queryByTitle('MIX-10 Base mix')).toBeNull();
    });
    await screen.findByTitle('KIT-01 Starter kit');
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });

    await waitFor(async () => {
      expect(rowsOf(await recipeTable())).toEqual([
        'KIT-01 Starter kit, Large | None published | Version 1 Draft',
      ]);
    });
  });

  it('#1519 TC1 has no filter by item for a person who may not search the items', async () => {
    renderInKit(
      <RecipeListScreen
        api={new MemoryProductionApi(sampleRecipes)}
        grants={viewGrants}
        onOpen={vi.fn()}
      />,
    );
    await recipeTable();

    expect(screen.queryByRole('combobox', { name: 'Output item' })).toBeNull();
  });

  it('#1519 TC1 adds the next page below the rows, until there is none', async () => {
    const memory = new MemoryProductionApi(sampleRecipes);
    const recipes = vi.fn<ProductionApi['recipes']>((query) =>
      memory.recipes({ ...query, pageSize: 1 }),
    );
    showList({ recipes });
    expect(rowsOf(await recipeTable())).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(async () => {
      expect(rowsOf(await recipeTable())).toHaveLength(2);
    });
    expect(recipes.mock.lastCall?.[0].pageToken).toBe('1');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('#1519 TC2 opens a recipe from its item', async () => {
    const onOpen = vi.fn();
    showList(undefined, { onOpen });

    fireEvent.click(await screen.findByRole('button', { name: 'MIX-10 Base mix' }));

    expect(onOpen).toHaveBeenCalledExactlyOnceWith(productionSampleIds.mixRecipe);
  });

  it('#1519 TC3 reads and shows nothing without the view permission', () => {
    const recipes = vi.fn<ProductionApi['recipes']>();
    showList({ recipes }, { grants: productionGrants('recipe', 'save') });

    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(recipes).not.toHaveBeenCalled();
  });

  it('#1519 TC4 says that the recipes are loading', async () => {
    showList();

    expect(screen.getByText('Loading')).toBeInTheDocument();
    await recipeTable();
  });

  it('#1519 TC4 says that no recipe has been written yet', async () => {
    const { container } = showList(new MemoryProductionApi([]));

    expect(await screen.findByText('No recipe has been written yet.')).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it('#1519 TC4 shows the recipes when a failed read is tried again', async () => {
    const page = await new MemoryProductionApi(sampleRecipes).recipes({ pageSize: 50 });
    const recipes = vi
      .fn<ProductionApi['recipes']>()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(page);
    const { container } = showList({ recipes });
    expect(await screen.findByText('The recipes could not be loaded.')).toBeInTheDocument();
    await expectNoViolations(container);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(rowsOf(await recipeTable())).toHaveLength(2);
  });

  it('#1519 TC4 says that the items could not be searched', async () => {
    renderInKit(
      <RecipeListScreen
        api={new MemoryProductionApi(sampleRecipes)}
        grants={viewGrants}
        findItems={() => Promise.reject(new Error('down'))}
        onOpen={vi.fn()}
      />,
    );

    expect(await screen.findByText(/The items could not be searched/)).toBeInTheDocument();
  });
});

describe('one recipe', () => {
  it('#1519 TC2 shows the newest version with its lines, stages, tolerances and outputs', async () => {
    showRecipe();

    expect(rowsOf(await screen.findByRole('table', { name: 'Materials' }))).toEqual([
      '1 | POW-01 Fine powder | First mix | 62.5 % | 1% under, 2.5% over | —',
      '2 | LIQ-02 Carrier liquid | Second mix | 37.5 % | 0% under, 1% over | Multiplied by the solid_share of the lotTakes the rounding difference',
    ]);
    expect(rowsOf(screen.getByRole('table', { name: 'Outputs' }))).toEqual([
      'Main output | MIX-10 Base mix | 98% of the batch',
      'By-product | TRM-01 Trimmings | 1.5% of the batch',
    ]);
    expect(screen.getByRole('heading', { name: 'Recipe MIX-10 Base mix' })).toBeInTheDocument();
    expect(screen.getByText('Written by Author One, 2 Dec 2026, 08:30')).toBeInTheDocument();
  });

  it('#1519 TC2 lists every version and shows the one that is chosen', async () => {
    showRecipe();
    const versions = await screen.findByRole('table', { name: 'Versions' });
    expect(within(versions).getAllByRole('row')).toHaveLength(2);

    fireEvent.click(within(versions).getByRole('button', { name: 'Version 1' }));

    expect(rowsOf(screen.getByRole('table', { name: 'Materials' }))).toEqual([
      '1 | POW-01 Fine powder | — | 100 % | 1% under, 1% over | —',
    ]);
    expect(within(versions).getByRole('button', { name: 'Version 1' })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('#1519 TC2 shows a recipe by quantity with its base batch', async () => {
    showRecipe(productionSampleIds.kitRecipe);

    expect(await screen.findByText('Quantities are for a batch of 1 pcs')).toBeInTheDocument();
    expect(rowsOf(screen.getByRole('table', { name: 'Materials' }))[0]).toContain('4.25 kg');
    expect(rowsOf(screen.getByRole('table', { name: 'Outputs' }))).toEqual([
      'Main output | KIT-01 Starter kit, Large | 1 pcs',
    ]);
  });

  it('#1519 TC3 reads and shows nothing without the view permission', () => {
    const recipe = vi.fn<ProductionApi['recipe']>();
    showRecipe(productionSampleIds.mixRecipe, { recipe }, productionGrants('order', 'view'));

    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
    expect(recipe).not.toHaveBeenCalled();
  });

  it('#1519 TC4 says that a recipe is loading, and that it is not there', async () => {
    showRecipe('0199c1a0-5b20-7abc-8def-0000000000ff');

    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(await screen.findByText('This recipe was not found.')).toBeInTheDocument();
  });

  it('#1519 TC4 shows the recipe when a failed read is tried again', async () => {
    const memory = new MemoryProductionApi(sampleRecipes);
    const stored = await memory.recipe(productionSampleIds.kitRecipe);
    const recipe = vi
      .fn<ProductionApi['recipe']>()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(stored);
    showRecipe(productionSampleIds.kitRecipe, { recipe });
    expect(await screen.findByText('The recipe could not be loaded.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table', { name: 'Materials' })).toBeInTheDocument();
  });
});

describe('the recipe screens for everyone', () => {
  it.each(['light', 'dark'] as const)('#1519 TC6 have no axe violations in %s', async (scheme) => {
    const api = new MemoryProductionApi(sampleRecipes);
    const { container } = renderInKit(
      <>
        <RecipeListScreen
          api={api}
          grants={viewGrants}
          findItems={findSampleItems}
          onOpen={vi.fn()}
        />
      </>,
      scheme,
    );
    await recipeTable();
    await expectNoViolations(container);
  });

  it('#1519 TC6 has no axe violations on one recipe', async () => {
    const { container } = showRecipe();
    await screen.findByRole('table', { name: 'Materials' });

    await expectNoViolations(container);
  });
});
