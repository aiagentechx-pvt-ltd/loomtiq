import {
  gateReadPaths,
  gateVisitResultSchema,
  gateVisitSchema,
  onSiteVisitsSchema,
  type OnSiteVisitsQuery,
  type RecordGateInInput,
  type RecordGateOutInput,
} from '@loomtiq/contracts';
import { readCommandRefusal, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type { GateApi, GateWriteResult } from './gate-api';

/** Paths the controller serves. Kept here so the merged GATE-T00 contract is not edited. */
const gateCommandPaths = {
  recordGateIn: '/v1/gate/visits',
  recordGateOut: '/v1/gate/visits/{gateVisitId}/gate-out',
} as const;

/** The `?pageSize=…&pageToken=…` part of the on-site read; empty when the query has neither. */
function queryString(query: OnSiteVisitsQuery = {}): string {
  const params = new URLSearchParams();
  if (query.pageSize !== undefined) {
    params.set('pageSize', String(query.pageSize));
  }
  if (query.pageToken !== undefined) {
    params.set('pageToken', query.pageToken);
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

type Send = (path: string, init?: RequestInit) => Promise<Response>;

async function postCommand(send: Send, path: string, command: unknown): Promise<GateWriteResult> {
  const response = await send(path, { method: 'POST', body: JSON.stringify(command) });
  if (!response.ok) {
    return { ok: false, failure: await readCommandRefusal(response) };
  }
  return { ok: true, visit: gateVisitResultSchema.parse(await readWriteSuccessData(response)) };
}

/** Browser client for the gate routes. The shell proxies `/v1` to the api. */
export function httpGateApi(fetchImpl: typeof fetch = fetch): GateApi {
  const send: Send = (path, init = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });

  return {
    async onSite(query) {
      const response = await send(`${gateReadPaths.onSite}${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The on-site visits could not be loaded.');
      }
      return onSiteVisitsSchema.parse(await readWriteSuccessData(response));
    },
    async visit(gateVisitId) {
      const response = await send(withPathId(gateReadPaths.visit, '{gateVisitId}', gateVisitId));
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The gate visit could not be loaded.');
      }
      return gateVisitSchema.parse(await readWriteSuccessData(response));
    },
    recordGateIn: (command: RecordGateInInput) =>
      postCommand(send, gateCommandPaths.recordGateIn, command),
    recordGateOut: (command: RecordGateOutInput) =>
      postCommand(
        send,
        withPathId(gateCommandPaths.recordGateOut, '{gateVisitId}', command.gateVisitId),
        command,
      ),
  };
}
