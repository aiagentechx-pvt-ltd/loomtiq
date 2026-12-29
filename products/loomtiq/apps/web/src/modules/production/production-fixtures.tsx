import { act, fireEvent, render, screen, within, type RenderResult } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { expect } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  MemoryProductionApi,
  sampleRecipes,
  type ProductionApi,
  sampleItems,
  sampleOrders,
  samplePlaces,
  sampleUnits,
  type FindItems,
  type FindPlaces,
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

export const findSamplePlaces: FindPlaces = (search) =>
  Promise.resolve(samplePlaces.filter(({ code }) => code.includes(search)));

export const loadSampleUnits: LoadUnits = () => Promise.resolve(sampleUnits);

/** The sample store, with some of its answers replaced. */
export function productionApiWith(replaced: Partial<ProductionApi> = {}): ProductionApi {
  const memory = new MemoryProductionApi(sampleRecipes, sampleOrders);
  return {
    recipes: (query) => memory.recipes(query),
    recipe: (recipeId) => memory.recipe(recipeId),
    saveRecipeVersion: (command) => memory.saveRecipeVersion(command),
    publishRecipeVersion: (command) => memory.publishRecipeVersion(command),
    retireRecipeVersion: (command) => memory.retireRecipeVersion(command),
    orders: (query) => memory.orders(query),
    order: (orderId) => memory.order(orderId),
    saveOrder: (command) => memory.saveOrder(command),
    releaseOrder: (command) => memory.releaseOrder(command),
    completeOrder: (command) => memory.completeOrder(command),
    closeOrder: (command) => memory.closeOrder(command),
    cancelOrder: (command) => memory.cancelOrder(command),
    acceptDeviation: (command) => memory.acceptDeviation(command),
    finishLine: (command) => memory.finishLine(command),
    reversePosting: (command) => memory.reversePosting(command),
    ...replaced,
  };
}

/** Waits for the first search of the pickers and for the units of a form. */
export const formIsReady = () => act(async () => Promise.resolve());

/** Types into the box with this label. */
export function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

/** Opens the picker with this name and takes one of its options. */
export async function choose(name: string | RegExp, optionName: string) {
  const picker = screen.getByRole('combobox', { name });
  fireEvent.mouseDown(picker);
  // Lists opened before stay in the page. The newest one comes last.
  const found = await screen.findAllByTitle(optionName);
  fireEvent.click(found[found.length - 1] ?? picker);
}

export async function expectNoViolations(container: HTMLElement) {
  const { violations } = await axe.run(container, { resultTypes: ['violations'] });
  expect(violations).toEqual([]);
}

/** The cells of each row of a table, joined. */
export function rowsOf(table: HTMLElement): string[] {
  const [, ...rows] = within(table).getAllByRole('row');
  return rows.map((row) =>
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent)
      .join(' | '),
  );
}

export function renderInKit(
  node: ReactNode,
  colorScheme: 'light' | 'dark' = 'light',
  timeZone = 'UTC',
): RenderResult {
  return render(
    <UiKitProvider timeZone={timeZone} colorScheme={colorScheme}>
      {node}
    </UiKitProvider>,
  );
}
