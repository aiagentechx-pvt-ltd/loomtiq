import { employeeListSchema, employeeOptionsSchema, employeeSchema } from '@loomtiq/contracts';
import { writeFailureSchema, type WriteFailureBody } from '@loomtiq/write/envelope';
import type {
  EmployeeApi,
  EmployeeListRequest,
  EmployeeLoadResult,
  EmployeeWriteResult,
} from './employee-api';

async function readFailure(response: Response): Promise<WriteFailureBody> {
  try {
    return writeFailureSchema.parse(await response.json());
  } catch {
    return { code: 'WRITE-001', message: 'The request is not valid.' };
  }
}

function queryString(query: EmployeeListRequest): string {
  const params = new URLSearchParams({
    status: query.status,
    search: query.search,
    page: String(query.page),
    pageSize: String(query.pageSize),
    sortField: query.sortField,
    sortDirection: query.sortDirection,
  });
  if (query.fnfStatus) {
    params.set('fnfStatus', query.fnfStatus);
  }
  if (query.accessRequested !== undefined) {
    params.set('accessRequested', String(query.accessRequested));
  }
  if (query.companyId) {
    params.set('companyId', query.companyId);
  }
  if (query.homeBranchId) {
    params.set('homeBranchId', query.homeBranchId);
  }
  return params.toString();
}

const BASE = '/workforce/employees';

/** Browser client. The shell proxies `/workforce` to the api. */
export function httpEmployeeApi(fetchImpl: typeof fetch = fetch): EmployeeApi {
  async function send(path: string, method: string, body: unknown): Promise<EmployeeWriteResult> {
    const response = await fetchImpl(path, {
      method,
      body: JSON.stringify(body),
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
    });
    if (!response.ok) {
      return { ok: false, failure: await readFailure(response) };
    }
    const payload = (await response.json()) as { data?: unknown };
    return { ok: true, data: employeeSchema.parse(payload.data) };
  }

  const at = (code: string, tail = '') => `${BASE}/${encodeURIComponent(code)}${tail}`;

  return {
    async list(query) {
      const response = await fetchImpl(`${BASE}?${queryString(query)}`, {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error('Employees could not be loaded.');
      }
      const payload = (await response.json()) as { data?: unknown };
      return employeeListSchema.parse(payload.data);
    },
    async options() {
      const response = await fetchImpl(`${BASE}/options`, { credentials: 'same-origin' });
      if (!response.ok) {
        throw new Error('Companies and branches could not be loaded.');
      }
      const payload = (await response.json()) as { data?: unknown };
      return employeeOptionsSchema.parse(payload.data);
    },
    async get(code): Promise<EmployeeLoadResult> {
      const response = await fetchImpl(at(code), { credentials: 'same-origin' });
      if (response.status === 404) {
        return { ok: true, data: null };
      }
      if (!response.ok) {
        return { ok: false };
      }
      const payload = (await response.json()) as { data?: unknown };
      if (payload.data === null || payload.data === undefined) {
        return { ok: true, data: null };
      }
      return { ok: true, data: employeeSchema.parse(payload.data) };
    },
    create: (body) => send(BASE, 'POST', body),
    update: (code, body) => send(at(code), 'PATCH', body),
    setStatus: (code, body) => send(at(code, '/status'), 'POST', body),
    recordSeparation: (code, body) => send(at(code, '/separation'), 'POST', body),
    updateSeparation: (code, body) => send(at(code, '/separation'), 'PATCH', body),
    approveSeparation: (code, body) => send(at(code, '/separation/approve'), 'POST', body),
    settleFnf: (code, body) => send(at(code, '/separation/fnf'), 'POST', body),
    requestAccess: (code, body) => send(at(code, '/access-request'), 'POST', body),
    cancelAccessRequest: (code, body) => send(at(code, '/access-request/cancel'), 'POST', body),
  };
}
