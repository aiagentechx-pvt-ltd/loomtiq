import {
  branchSchema,
  costCentreListSchema,
  unitDetailSchema,
  unitNodeSchema,
  unitParentOptionsSchema,
  unitTreeSchema,
} from '@loomtiq/contracts';
import { writeFailureSchema, type WriteFailureBody } from '@loomtiq/write/envelope';
import type { BranchCreateResult, UnitApi, UnitWriteResult } from './unit-api';

const BASE = '/master-data/organisation/units';

async function readFailure(response: Response): Promise<WriteFailureBody> {
  try {
    return writeFailureSchema.parse(await response.json());
  } catch {
    return { code: 'WRITE-001', message: 'The request is not valid.' };
  }
}

/** Browser client. The shell proxies `/master-data` to the api. */
export function httpUnitApi(fetchImpl: typeof fetch = fetch): UnitApi {
  async function read(path: string): Promise<unknown> {
    const response = await fetchImpl(path, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error('The request failed.');
    }
    return ((await response.json()) as { data?: unknown }).data;
  }

  async function post(
    path: string,
    body: unknown,
  ): Promise<{ ok: true; data: unknown } | { ok: false; failure: WriteFailureBody }> {
    const response = await fetchImpl(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      return { ok: false, failure: await readFailure(response) };
    }
    return { ok: true, data: ((await response.json()) as { data?: unknown }).data };
  }

  async function send(path: string, body: unknown): Promise<UnitWriteResult> {
    const result = await post(path, body);
    return result.ok ? { ok: true, data: unitNodeSchema.parse(result.data) } : result;
  }

  return {
    async tree(query) {
      const params = new URLSearchParams({
        asOf: query.asOf,
        includeInactive: String(query.includeInactive),
      });
      return unitTreeSchema.parse(await read(`${BASE}?${params.toString()}`));
    },
    async detail(id, asOf) {
      const data = await read(`${BASE}/${encodeURIComponent(id)}?asOf=${asOf}`);
      return data === null || data === undefined ? null : unitDetailSchema.parse(data);
    },
    async parentOptions(level, asOf, page = {}) {
      const params = new URLSearchParams({ level, asOf });
      const { companyId, search, pageSize, pageToken } = page;
      if (companyId !== undefined) {
        params.set('companyId', companyId);
      }
      if (search !== undefined) {
        params.set('search', search);
      }
      if (pageSize !== undefined) {
        params.set('pageSize', String(pageSize));
      }
      if (pageToken !== undefined) {
        params.set('pageToken', pageToken);
      }
      return unitParentOptionsSchema.parse(
        await read(`${BASE}/parent-options?${params.toString()}`),
      );
    },
    async costCentres(unitId, asOf) {
      const params = new URLSearchParams({ unitId, asOf, status: 'active' });
      return costCentreListSchema.parse(
        await read(`/master-data/organisation/cost-centres?${params.toString()}`),
      ).rows;
    },
    create(body) {
      return send(BASE, body);
    },
    async createBranch(body): Promise<BranchCreateResult> {
      const result = await post('/master-data/organisation/branches', body);
      if (!result.ok) {
        return result;
      }
      const branch = branchSchema.parse(result.data);
      return { ok: true, data: { id: branch.id, name: branch.name } };
    },
    move(id, body) {
      return send(`${BASE}/${encodeURIComponent(id)}/move`, body);
    },
    setInactive(id, body) {
      return send(`${BASE}/${encodeURIComponent(id)}/inactive`, body);
    },
  };
}
