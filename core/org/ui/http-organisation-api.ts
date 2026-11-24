import { organisationSchema, type OrganisationData } from '@loomtiq/contracts';
import { writeFailureSchema, type WriteFailureBody } from '@loomtiq/write/envelope';
import type {
  OrganisationApi,
  OrganisationHistoryRow,
  OrganisationLoadResult,
  OrganisationWriteResult,
} from './organisation-api';

async function readFailure(response: Response): Promise<WriteFailureBody> {
  try {
    return writeFailureSchema.parse(await response.json());
  } catch {
    return { code: 'WRITE-001', message: 'The request is not valid.' };
  }
}

/** Browser client. The shell proxies `/master-data` to the api. */
export function httpOrganisationApi(fetchImpl: typeof fetch = fetch): OrganisationApi {
  async function send(path: string, init?: RequestInit): Promise<OrganisationWriteResult> {
    const response = await fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init?.headers },
    });
    if (!response.ok) {
      return { ok: false, failure: await readFailure(response) };
    }
    const body = (await response.json()) as { data?: unknown };
    return { ok: true, data: organisationSchema.parse(body.data) };
  }

  return {
    async load(): Promise<OrganisationLoadResult> {
      const response = await fetchImpl('/master-data/organisation', { credentials: 'same-origin' });
      if (!response.ok) {
        return { ok: false };
      }
      const body = (await response.json()) as { data?: unknown };
      if (body.data === null || body.data === undefined) {
        return { ok: true, data: null };
      }
      return { ok: true, data: organisationSchema.parse(body.data) };
    },
    create(body: unknown) {
      return send('/master-data/organisation', { method: 'POST', body: JSON.stringify(body) });
    },
    update(body: unknown) {
      return send('/master-data/organisation', { method: 'PATCH', body: JSON.stringify(body) });
    },
    history(): Promise<readonly OrganisationHistoryRow[]> {
      // The history route stays deny-all until the authorizer can see the principal.
      return Promise.resolve([]);
    },
  };
}

export type { OrganisationData };
