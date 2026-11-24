import {
  branchListSchema,
  branchSchema,
  branchCompanyOptionsSchema,
  type BranchData,
} from '@loomtiq/contracts';
import { writeFailureSchema, type WriteFailureBody } from '@loomtiq/write/envelope';
import type {
  BranchApi,
  BranchListRequest,
  BranchLoadResult,
  BranchWriteResult,
} from './branch-api';

async function readFailure(response: Response): Promise<WriteFailureBody> {
  try {
    return writeFailureSchema.parse(await response.json());
  } catch {
    return { code: 'WRITE-001', message: 'The request is not valid.' };
  }
}

function queryString(query: BranchListRequest): string {
  const params = new URLSearchParams({
    status: query.status,
    search: query.search,
    page: String(query.page),
    pageSize: String(query.pageSize),
    sortField: query.sortField,
    sortDirection: query.sortDirection,
  });
  if (query.companyId) {
    params.set('companyId', query.companyId);
  }
  return params.toString();
}

/** Browser client. The shell proxies `/master-data` to the api. */
export function httpBranchApi(fetchImpl: typeof fetch = fetch): BranchApi {
  async function send(path: string, init?: RequestInit): Promise<BranchWriteResult> {
    const response = await fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init?.headers },
    });
    if (!response.ok) {
      return { ok: false, failure: await readFailure(response) };
    }
    const body = (await response.json()) as { data?: unknown };
    return { ok: true, data: branchSchema.parse(body.data) };
  }

  return {
    async list(query) {
      const response = await fetchImpl(`/master-data/organisation/branches?${queryString(query)}`, {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error('Branches could not be loaded.');
      }
      const body = (await response.json()) as { data?: unknown };
      return branchListSchema.parse(body.data);
    },
    async companyOptions() {
      const response = await fetchImpl('/master-data/organisation/branches/company-options', {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error('Companies could not be loaded.');
      }
      const body = (await response.json()) as { data?: unknown };
      return branchCompanyOptionsSchema.parse(body.data).rows;
    },
    async get(code): Promise<BranchLoadResult> {
      const response = await fetchImpl(
        `/master-data/organisation/branches/${encodeURIComponent(code)}`,
        { credentials: 'same-origin' },
      );
      if (response.status === 404) {
        return { ok: true, data: null };
      }
      if (!response.ok) {
        return { ok: false };
      }
      const body = (await response.json()) as { data?: unknown };
      if (body.data === null || body.data === undefined) {
        return { ok: true, data: null };
      }
      return { ok: true, data: branchSchema.parse(body.data) };
    },
    create(body) {
      return send('/master-data/organisation/branches', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    update(code, body) {
      return send(`/master-data/organisation/branches/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
    },
    setStatus(code, body) {
      return send(`/master-data/organisation/branches/${encodeURIComponent(code)}/status`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    move(code, body) {
      return send(`/master-data/organisation/branches/${encodeURIComponent(code)}/move`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
  };
}

export type { BranchData };
