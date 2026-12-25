import { render, type RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  MemoryProductionApi,
  sampleRecipes,
  type ProductionApi,
  sampleItems,
  sampleUnits,
  type FindItems,
  type LoadUnits,
} from '@loomtiq/production/ui';

export const productionGrants = (menu: string, ...actions: string[]) => [
  { module: 'production', menu, actions },
];

/** Finds the sample items whose code or name holds the text. */
export const findSampleItems: FindItems = (search) => {
  const text = search.toLowerCase();
  return Promise.resolve(
    sampleItems.filter(({ code, name }) => `${code} ${name}`.toLowerCase().includes(text)),
  );
};

export const loadSampleUnits: LoadUnits = () => Promise.resolve(sampleUnits);

/** The sample store, with some of its answers replaced. */
export function productionApiWith(replaced: Partial<ProductionApi> = {}): ProductionApi {
  const memory = new MemoryProductionApi(sampleRecipes);
  return {
    recipes: (query) => memory.recipes(query),
    recipe: (recipeId) => memory.recipe(recipeId),
    saveRecipeVersion: (command) => memory.saveRecipeVersion(command),
    publishRecipeVersion: (command) => memory.publishRecipeVersion(command),
    retireRecipeVersion: (command) => memory.retireRecipeVersion(command),
    ...replaced,
  };
}

export function renderInKit(
  node: ReactNode,
  colorScheme: 'light' | 'dark' = 'light',
): RenderResult {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      {node}
    </UiKitProvider>,
  );
}
