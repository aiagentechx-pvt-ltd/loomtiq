import { describe, expect, it, vi } from 'vitest';
import { productionFloorPaths, productionOrderPaths, recipePaths } from '@loomtiq/contracts';
import { WriteErrorCode } from '@loomtiq/write/envelope';
import { httpProductionApi } from './http-production-api';
import { MemoryProductionApi } from './memory-production-api';
import { productionSampleIds, sampleRecipes } from './production-sample';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const memory = new MemoryProductionApi(sampleRecipes);

const change = {
  commandId: '0199c1a0-5b20-7abc-8def-0000000000f1',
  recipeVersionId: '0199c1a0-5b20-7abc-8def-0000000000e2',
  expectedVersion: 1,
};

const orderChange = {
  commandId: change.commandId,
  orderId: '0199c1a0-5b20-7abc-8def-0000000000e3',
  expectedVersion: 1,
};

const refusal = { code: 'order_step_not_allowed', message: 'x' };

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

  it('#1520 TC4 publishes a version and reads its new status', async () => {
    const { commandId, recipeVersionId } = change;
    const result = { commandId, recipeVersionId, status: 'published', version: 2 };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: result }));

    expect(await httpProductionApi(fetchImpl).publishRecipeVersion(change)).toEqual({
      ok: true,
      result,
    });
    const [path, init] = fetchImpl.mock.calls[0] ?? [];
    expect(path).toBe(recipePaths.publishVersion);
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify(change) });
  });

  it.each([
    ['completeOrder', productionOrderPaths.complete],
    ['closeOrder', productionOrderPaths.close],
    ['cancelOrder', productionOrderPaths.cancel],
    ['acceptDeviation', productionFloorPaths.acceptDeviation],
    ['finishLine', productionFloorPaths.finishLine],
    ['reversePosting', productionFloorPaths.reversePosting],
  ] as const)('#1523 TC5 sends the command of %s to %s', async (command, path) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply(refusal, 409));
    const api = httpProductionApi(fetchImpl);
    const send: Record<typeof command, () => Promise<unknown>> = {
      completeOrder: () => api.completeOrder(orderChange),
      closeOrder: () => api.closeOrder(orderChange),
      cancelOrder: () => api.cancelOrder({ ...orderChange, reasonCode: 'no_longer_needed' }),
      acceptDeviation: () =>
        api.acceptDeviation({
          commandId: change.commandId,
          orderLineId: orderChange.orderId,
          limit: { side: 'upper', quantity: { value: '2', unit: 'KGM' } },
          reason: 'A wet batch',
        }),
      finishLine: () =>
        api.finishLine({ commandId: change.commandId, orderLineId: orderChange.orderId }),
      reversePosting: () =>
        api.reversePosting({
          commandId: change.commandId,
          businessDate: '2026-12-22',
          orderId: orderChange.orderId,
          movementId: orderChange.orderId,
          reasonCode: 'entered_twice',
        }),
    };
    await send[command]();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(path);
  });

  it('#1520 TC5 gives a coded refusal back with the fields it names', async () => {
    const failure = {
      code: WriteErrorCode.invalid,
      message: 'x',
      fields: [{ field: 'lines.0', message: 'This item is not active.' }],
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply(failure, 400));

    expect(await httpProductionApi(fetchImpl).retireRecipeVersion(change)).toMatchObject({
      ok: false,
      failure,
    });
  });

  it('throws on an answer without a code, so the command can be sent again', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 504 }));

    await expect(httpProductionApi(fetchImpl).retireRecipeVersion(change)).rejects.toThrow();
  });
});
