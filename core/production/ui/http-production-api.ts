import {
  recipePageSchema,
  recipePaths,
  recipeSchema,
  type RecipeListQuery,
} from '@loomtiq/contracts';
import { readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type { ProductionApi } from './production-api';

const HTTP_NOT_FOUND = 404;

function searchOf(query: RecipeListQuery): string {
  const given = Object.entries(query).filter(([, value]) => value !== undefined);
  return new URLSearchParams(given.map(([name, value]) => [name, String(value)])).toString();
}

/** Browser client for the production routes. The shell proxies `/v1` to the api. */
export function httpProductionApi(fetchImpl: typeof fetch = fetch): ProductionApi {
  const read = (path: string) => fetchImpl(path, { credentials: 'same-origin' });

  return {
    async recipes(query) {
      const response = await read(`${recipePaths.list}?${searchOf(query)}`);
      if (!response.ok) {
        throw new Error('The recipes could not be loaded.');
      }
      return recipePageSchema.parse(await readWriteSuccessData(response));
    },
    async recipe(recipeId) {
      const response = await read(withPathId(recipePaths.detail, '{recipeId}', recipeId));
      if (response.status === HTTP_NOT_FOUND) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The recipe could not be loaded.');
      }
      return recipeSchema.parse(await readWriteSuccessData(response));
    },
  };
}
