import {
  recipePageSchema,
  recipePaths,
  recipeSchema,
  recipeVersionStatusResultSchema,
  saveRecipeVersionResultSchema,
  type RecipeListQuery,
} from '@loomtiq/contracts';
import { readCommandRefusal, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type { ProductionApi, ProductionWriteResult } from './production-api';

const HTTP_NOT_FOUND = 404;

function searchOf(query: RecipeListQuery): string {
  const given = Object.entries(query).filter(([, value]) => value !== undefined);
  return new URLSearchParams(given.map(([name, value]) => [name, String(value)])).toString();
}

/** Browser client for the production routes. The shell proxies `/v1` to the api. */
export function httpProductionApi(fetchImpl: typeof fetch = fetch): ProductionApi {
  const read = (path: string) => fetchImpl(path, { credentials: 'same-origin' });

  /**
   * Only a coded refusal is a judged answer. Any other failed answer throws, so the screen keeps the
   * command and its id for the next try.
   */
  async function post<Result>(
    path: string,
    command: unknown,
    readResult: (payload: unknown) => Result,
  ): Promise<ProductionWriteResult<Result>> {
    const response = await fetchImpl(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    });
    return response.ok
      ? { ok: true, result: readResult(await readWriteSuccessData(response)) }
      : { ok: false, failure: await readCommandRefusal(response) };
  }

  const readStatus = (payload: unknown) => recipeVersionStatusResultSchema.parse(payload);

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
    saveRecipeVersion: (command) =>
      post(recipePaths.saveVersion, command, (payload) =>
        saveRecipeVersionResultSchema.parse(payload),
      ),
    publishRecipeVersion: (command) => post(recipePaths.publishVersion, command, readStatus),
    retireRecipeVersion: (command) => post(recipePaths.retireVersion, command, readStatus),
  };
}
