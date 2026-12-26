import { describe, expect, it, vi } from 'vitest';
import { recipePaths } from '@loomtiq/contracts';
import { httpProductionApi } from './http-production-api';
import { MemoryProductionApi } from './memory-production-api';
import { productionSampleIds, sampleRecipes } from './production-sample';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const memory = new MemoryProductionApi(sampleRecipes);

describe('http production api', () => {
  it('#1519 TC1 reads the recipes with only the filters that are set', async () => {
    const page = await memory.recipes({ pageSize: 50 });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: page }));
    const read = await httpProductionApi(fetchImpl).recipes({
      status: 'draft',
      outputItemId: undefined,
      pageSize: 50,
    });

    expect(read).toEqual(page);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${recipePaths.list}?status=draft&pageSize=50`);
  });

  it('#1519 TC2 reads one recipe by its id, and null when there is none', async () => {
    const recipe = await memory.recipe(productionSampleIds.mixRecipe);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: recipe }))
      .mockResolvedValueOnce(reply({ code: 'recipe_not_found', message: 'x' }, 404));
    const api = httpProductionApi(fetchImpl);

    expect(await api.recipe(productionSampleIds.mixRecipe)).toEqual(recipe);
    expect(await api.recipe(productionSampleIds.kitRecipe)).toBeNull();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      recipePaths.detail.replace('{recipeId}', productionSampleIds.mixRecipe),
    );
  });

  it('#1519 TC4 fails when a read is not answered with rows', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(reply({ code: 'AUTH-005', message: 'x' }, 403)));
    const api = httpProductionApi(fetchImpl);

    await expect(api.recipes({ pageSize: 50 })).rejects.toThrow('could not be loaded');
    await expect(api.recipe(productionSampleIds.mixRecipe)).rejects.toThrow('could not be loaded');
  });
});
