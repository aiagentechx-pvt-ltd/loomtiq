import {
  orderLineResultSchema,
  productionFloorPaths,
  productionOrderPageSchema,
  productionOrderPaths,
  productionOrderSchema,
  productionOrderStatusResultSchema,
  recipePageSchema,
  recipePaths,
  recipeSchema,
  recipeVersionStatusResultSchema,
  releaseProductionOrderResultSchema,
  reverseOrderPostingResultSchema,
  saveProductionOrderResultSchema,
  saveRecipeVersionResultSchema,
} from '@loomtiq/contracts';
import { withPathId } from '@loomtiq/write/envelope';
import { httpClient } from './http-client';
import type { ProductionApi } from './production-api';

/** Browser client for the production routes. The shell proxies `/v1` to the api. */
export function httpProductionApi(fetchImpl: typeof fetch = fetch): ProductionApi {
  const { readPage, readRecord, post } = httpClient(fetchImpl);
  return {
    recipes: (query) =>
      readPage(recipePaths.list, { query, name: 'recipes', schema: recipePageSchema }),
    recipe: (recipeId) =>
      readRecord(withPathId(recipePaths.detail, '{recipeId}', recipeId), {
        name: 'recipe',
        schema: recipeSchema,
      }),
    saveRecipeVersion: (command) =>
      post(recipePaths.saveVersion, command, saveRecipeVersionResultSchema),
    publishRecipeVersion: (command) =>
      post(recipePaths.publishVersion, command, recipeVersionStatusResultSchema),
    retireRecipeVersion: (command) =>
      post(recipePaths.retireVersion, command, recipeVersionStatusResultSchema),
    orders: (query) =>
      readPage(productionOrderPaths.list, {
        query,
        name: 'production orders',
        schema: productionOrderPageSchema,
      }),
    order: (orderId) =>
      readRecord(withPathId(productionOrderPaths.detail, '{orderId}', orderId), {
        name: 'production order',
        schema: productionOrderSchema,
      }),
    saveOrder: (command) =>
      post(productionOrderPaths.save, command, saveProductionOrderResultSchema),
    releaseOrder: (command) =>
      post(productionOrderPaths.release, command, releaseProductionOrderResultSchema),
    completeOrder: (command) =>
      post(productionOrderPaths.complete, command, productionOrderStatusResultSchema),
    closeOrder: (command) =>
      post(productionOrderPaths.close, command, productionOrderStatusResultSchema),
    cancelOrder: (command) =>
      post(productionOrderPaths.cancel, command, productionOrderStatusResultSchema),
    acceptDeviation: (command) =>
      post(productionFloorPaths.acceptDeviation, command, orderLineResultSchema),
    finishLine: (command) => post(productionFloorPaths.finishLine, command, orderLineResultSchema),
    reversePosting: (command) =>
      post(productionFloorPaths.reversePosting, command, reverseOrderPostingResultSchema),
  };
}
