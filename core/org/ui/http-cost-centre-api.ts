import { costCentreListSchema, costCentreSchema, unitTreeSchema } from '@loomtiq/contracts';
import { writeFailureSchema, type WriteFailureBody } from '@loomtiq/write/envelope';
import type { CostCentreApi, CostCentreWriteResult } from './cost-centre-api';

const BASE = '/master-data/organisation/cost-centres';

async function readFailure(response: Response): Promise<WriteFailureBody> {
  try {
    return writeFailureSchema.parse(await response.json());
  } catch {
    return { code: 'WRITE-001', message: 'The request is not valid.' };
  }
}

/** Browser client. The shell proxies `/master-data` to the api. */
export function httpCostCentreApi(fetchImpl: typeof fetch = fetch): CostCentreApi {
  async function read(path: string): Promise<unknown> {
    const response = await fetchImpl(path, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error('The request failed.');
    }
    return ((await response.json()) as { data?: unknown }).data;
  }

  async function send(
    path: string,
    method: 'POST' | 'PATCH',
    body: unknown,
  ): Promise<CostCentreWriteResult> {
    const response = await fetchImpl(path, {
      method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      return { ok: false, failure: await readFailure(response) };
    }
    const payload = (await response.json()) as { data?: unknown };
    return { ok: true, data: costCentreSchema.parse(payload.data) };
  }

  return {
    async list(query) {
      const params = new URLSearchParams({ asOf: query.asOf });
      if (query.search) {
        params.set('search', query.search);
      }
      if (query.status) {
        params.set('status', query.status);
      }
      if (query.mappedLevel) {
        params.set('mappedLevel', query.mappedLevel);
      }
      if (query.unitId) {
        params.set('unitId', query.unitId);
      }
      return costCentreListSchema.parse(await read(`${BASE}?${params.toString()}`));
    },
    async get(id, asOf) {
      const data = await read(`${BASE}/${encodeURIComponent(id)}?asOf=${asOf}`);
      return data === null || data === undefined ? null : costCentreSchema.parse(data);
    },
    async units(asOf) {
      const data = await read(`/master-data/organisation/units?asOf=${asOf}`);
      return unitTreeSchema.parse(data).rows;
    },
    create(body) {
      return send(BASE, 'POST', body);
    },
    update(id, body) {
      return send(`${BASE}/${encodeURIComponent(id)}`, 'PATCH', body);
    },
  };
}
