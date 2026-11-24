import {
  endOtherSessionsSchema,
  profileSchema,
  setOwnDefaultBranchSchema,
  type Profile,
} from '@loomtiq/contracts';
import { z } from 'zod';

/** Reached only through `await import('../session/profile')`: it carries the full zod. */

const failureSchema = z.object({
  code: z.string().optional(),
  fields: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
});

/** `GET /auth/profile`. Throws on a refusal or a body that is not the contract. */
export async function readProfile(fetchFn: typeof fetch = fetch): Promise<Profile> {
  const response = await fetchFn('/auth/profile', { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error(`GET /auth/profile answered ${String(response.status)}`);
  }
  return z.object({ data: profileSchema }).parse(await response.json()).data;
}

/**
 * `PATCH /auth/default-branch`. A `WRITE-001` on `branchId` hands back its message for the field;
 * any other refusal is `null`, and the screen says the save did not go through.
 */
export async function setDefaultBranch(
  branchId: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; message: string | null }> {
  const body = setOwnDefaultBranchSchema.parse({ branchId });
  let response: Response;
  try {
    response = await fetchFn('/auth/default-branch', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, message: null };
  }
  if (response.ok) {
    return { ok: true };
  }
  const failure = failureSchema.safeParse(await response.json().catch(() => null));
  const field = failure.success
    ? failure.data.fields?.find((entry) => entry.field === 'branchId')
    : undefined;
  return { ok: false, message: field?.message ?? null };
}

/** `POST /auth/sessions/end-others`: how many other sessions ended, or null when it did not go through. */
export async function endOtherSessions(fetchFn: typeof fetch = fetch): Promise<number | null> {
  try {
    const response = await fetchFn('/auth/sessions/end-others', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (!response.ok) {
      return null;
    }
    return z.object({ data: endOtherSessionsSchema }).parse(await response.json()).data.ended;
  } catch {
    return null;
  }
}
