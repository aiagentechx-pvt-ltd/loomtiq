import type {
  ApplicationData,
  ApplicationId,
  PolicySource,
  PolicyValuesPatch,
  PolicyView,
  UpdatePolicyInput,
} from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { AdminResult } from './admin-api';

export type { PolicySource, PolicyView };

/** A partial `PolicyValues`. A null value removes the override at the level being saved. */
export type PolicyPatchValues = PolicyValuesPatch;

export type PolicyPatch = UpdatePolicyInput;

export type PolicyApplication = ApplicationData;

export interface PolicyApi {
  readPolicy(application: ApplicationId | null): Promise<AdminResult<PolicyView>>;
  savePolicy(body: PolicyPatch): Promise<AdminResult<PolicyView>>;
  listApplications(): Promise<AdminResult<PolicyApplication[]>>;
}

async function readResult<T>(response: Response): Promise<AdminResult<T>> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (response.ok && typeof body === 'object' && body !== null && 'data' in body) {
    return { ok: true, data: (body as { data: T }).data };
  }
  const parsed = writeFailureSchema.safeParse(body);
  if (parsed.success) {
    return {
      ok: false,
      failure: {
        code: parsed.data.code,
        message: parsed.data.message,
        fields: parsed.data.fields,
        conflict: parsed.data.conflict,
      },
    };
  }
  return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
}

/** Browser client for the sign-in and session policy routes. */
export function createHttpPolicyApi(): PolicyApi {
  return {
    async readPolicy(application) {
      const query = application ? `?application=${encodeURIComponent(application)}` : '';
      return readResult(await fetch(`/access/policy${query}`, { credentials: 'same-origin' }));
    },
    async savePolicy(body) {
      return readResult(
        await fetch('/access/policy', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
    async listApplications() {
      return readResult(await fetch('/access/applications', { credentials: 'same-origin' }));
    },
  };
}
