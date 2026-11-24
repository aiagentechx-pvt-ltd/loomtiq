import {
  companyListSchema,
  companySchema,
  companyWhereUsedSchema,
  type CompanyData,
} from '@loomtiq/contracts';
import { writeFailureSchema, type WriteFailureBody } from '@loomtiq/write/envelope';
import type {
  CompanyApi,
  CompanyListRequest,
  CompanyLoadResult,
  CompanyWriteResult,
} from './company-api';

async function readFailure(response: Response): Promise<WriteFailureBody> {
  try {
    return writeFailureSchema.parse(await response.json());
  } catch {
    return { code: 'WRITE-001', message: 'The request is not valid.' };
  }
}

function queryString(query: CompanyListRequest): string {
  const params = new URLSearchParams({
    status: query.status,
    search: query.search,
    page: String(query.page),
    pageSize: String(query.pageSize),
    sortField: query.sortField,
    sortDirection: query.sortDirection,
  });
  return params.toString();
}

/** Browser client. The shell proxies `/master-data` to the api. */
export function httpCompanyApi(fetchImpl: typeof fetch = fetch): CompanyApi {
  async function send(path: string, init?: RequestInit): Promise<CompanyWriteResult> {
    const response = await fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init?.headers },
    });
    if (!response.ok) {
      return { ok: false, failure: await readFailure(response) };
    }
    const body = (await response.json()) as { data?: unknown };
    return { ok: true, data: companySchema.parse(body.data) };
  }

  return {
    async list(query) {
      const response = await fetchImpl(
        `/master-data/organisation/companies?${queryString(query)}`,
        {
          credentials: 'same-origin',
        },
      );
      if (!response.ok) {
        throw new Error('Companies could not be loaded.');
      }
      const body = (await response.json()) as { data?: unknown };
      return companyListSchema.parse(body.data);
    },
    async get(code): Promise<CompanyLoadResult> {
      const response = await fetchImpl(
        `/master-data/organisation/companies/${encodeURIComponent(code)}`,
        {
          credentials: 'same-origin',
        },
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
      return { ok: true, data: companySchema.parse(body.data) };
    },
    create(body) {
      return send('/master-data/organisation/companies', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    update(code, body) {
      return send(`/master-data/organisation/companies/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
    },
    setStatus(code, body) {
      return send(`/master-data/organisation/companies/${encodeURIComponent(code)}/status`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    async whereUsed(code) {
      const response = await fetchImpl(
        `/master-data/organisation/companies/${encodeURIComponent(code)}/where-used`,
        { credentials: 'same-origin' },
      );
      if (!response.ok) {
        throw new Error('Where used could not be loaded.');
      }
      const body = (await response.json()) as { data?: unknown };
      if (body.data === null || body.data === undefined) {
        throw new Error('Where used could not be loaded.');
      }
      return companyWhereUsedSchema.parse(body.data);
    },
  };
}

export type { CompanyData };
