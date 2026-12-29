import {
  cancelDispatchResultSchema,
  dispatchGateOutResultSchema,
  dispatchListSchema,
  dispatchLookupSchema,
  dispatchPaths,
  dispatchResultSchema,
  dispatchSheetSchema,
  readyDispatchesSchema,
} from '@loomtiq/contracts';
import { readCommandRefusal, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type { ShippingApi } from './shipping-api';

type Send = (path: string, init?: RequestInit) => Promise<Response>;

/**
 * Only a coded refusal is a judged answer. Any other non-2xx answer (a gateway timeout, a 500 with
 * no code, a sign-in that ended) throws `CommandNotJudgedError`, so the screen keeps the command id.
 */
async function post(send: Send, path: string, command: unknown) {
  const response = await send(path, { method: 'POST', body: JSON.stringify(command) });
  if (!response.ok) {
    return { ok: false, failure: await readCommandRefusal(response) } as const;
  }
  return { ok: true, payload: await readWriteSuccessData(response) } as const;
}

async function loadReadyDispatchesOfStock(send: Send, stockKeyId: string) {
  const response = await send(
    `${dispatchPaths.byStockKey}?${new URLSearchParams({ stockKeyId }).toString()}`,
  );
  if (!response.ok) {
    throw new Error('The dispatches of this stock could not be loaded.');
  }
  return readyDispatchesSchema.parse(await readWriteSuccessData(response)).dispatches;
}

/** Browser client for the dispatch routes. The shell proxies `/v1` to the api. */
export function httpShippingApi(fetchImpl: typeof fetch = fetch): ShippingApi {
  const send: Send = (path, init = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });

  return {
    async createDispatch(command) {
      const posted = await post(send, dispatchPaths.create, command);
      return posted.ok ? { ok: true, result: dispatchResultSchema.parse(posted.payload) } : posted;
    },
    async dispatches(status) {
      const query = status === undefined ? '' : `?${new URLSearchParams({ status }).toString()}`;
      const response = await send(`${dispatchPaths.list}${query}`);
      if (!response.ok) {
        throw new Error('The dispatches could not be loaded.');
      }
      return dispatchListSchema.parse(await readWriteSuccessData(response));
    },
    async dispatch(dispatchId) {
      const response = await send(withPathId(dispatchPaths.sheet, '{dispatchId}', dispatchId));
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The dispatch could not be loaded.');
      }
      return dispatchSheetSchema.parse(await readWriteSuccessData(response));
    },
    async lookupDispatch(code) {
      const response = await send(
        `${dispatchPaths.lookup}?${new URLSearchParams({ code }).toString()}`,
      );
      if (!response.ok) {
        throw new Error('The dispatch could not be looked up.');
      }
      return dispatchLookupSchema.parse(await readWriteSuccessData(response)).dispatch;
    },
    readyDispatchesOfStock: (stockKeyId) => loadReadyDispatchesOfStock(send, stockKeyId),
    async gateOut(command) {
      const posted = await post(send, dispatchPaths.gateOut, command);
      return posted.ok
        ? { ok: true, result: dispatchGateOutResultSchema.parse(posted.payload) }
        : posted;
    },
    async cancelDispatch(command) {
      const posted = await post(send, dispatchPaths.cancel, command);
      return posted.ok
        ? { ok: true, result: cancelDispatchResultSchema.parse(posted.payload) }
        : posted;
    },
  };
}
