import {
  dispatchGateOutResultSchema,
  dispatchListSchema,
  dispatchLookupSchema,
  dispatchPaths,
  dispatchResultSchema,
  dispatchSheetSchema,
} from '@loomtiq/contracts';
import { readWriteFailure, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type { ShippingApi } from './shipping-api';

type Send = (path: string, init?: RequestInit) => Promise<Response>;

async function post(send: Send, path: string, command: unknown) {
  const response = await send(path, { method: 'POST', body: JSON.stringify(command) });
  if (!response.ok) {
    return { ok: false, failure: await readWriteFailure(response) } as const;
  }
  return { ok: true, payload: await readWriteSuccessData(response) } as const;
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
    async gateOut(command) {
      const posted = await post(send, dispatchPaths.gateOut, command);
      return posted.ok
        ? { ok: true, result: dispatchGateOutResultSchema.parse(posted.payload) }
        : posted;
    },
  };
}
