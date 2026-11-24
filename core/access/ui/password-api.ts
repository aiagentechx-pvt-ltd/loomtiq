import {
  passwordRulesSchema,
  type ChangePasswordInput,
  type PasswordRules,
} from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { AdminResult } from './admin-api';

export type { ChangePasswordInput, PasswordRules };

/**
 * `invalid`: `WRITE-001`, each `fields[].message` a catalogue key.
 * `busy`: `503`, too many password checks were running; the password is unchanged.
 */
export type ChangePasswordResult =
  | { ok: true }
  | { ok: false; kind: 'invalid'; fields: readonly { field: string; message: string }[] }
  | { ok: false; kind: 'busy' }
  | { ok: false; kind: 'failed'; code: string | null };

export interface PasswordApi {
  readRules(): Promise<AdminResult<PasswordRules>>;
  changePassword(body: ChangePasswordInput): Promise<ChangePasswordResult>;
}

async function bodyOf(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Browser client for `GET /auth/password-rules` and `POST /auth/change-password`. */
export function createHttpPasswordApi(): PasswordApi {
  return {
    async readRules() {
      const response = await fetch('/auth/password-rules', { credentials: 'same-origin' });
      const body = await bodyOf(response);
      if (response.ok && typeof body === 'object' && body !== null && 'data' in body) {
        const rules = passwordRulesSchema.safeParse((body as { data: unknown }).data);
        if (rules.success) {
          return { ok: true, data: rules.data };
        }
      }
      const failure = writeFailureSchema.safeParse(body);
      return {
        ok: false,
        failure: failure.success
          ? { code: failure.data.code, message: failure.data.message }
          : { code: 'WRITE-001', message: 'The request is not valid.' },
      };
    },
    async changePassword(input) {
      const response = await fetch('/auth/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (response.status === 204) {
        return { ok: true };
      }
      if (response.status === 503) {
        return { ok: false, kind: 'busy' };
      }
      const failure = writeFailureSchema.safeParse(await bodyOf(response));
      if (!failure.success) {
        return { ok: false, kind: 'failed', code: null };
      }
      if (failure.data.code === 'WRITE-001' && failure.data.fields) {
        return {
          ok: false,
          kind: 'invalid',
          fields: failure.data.fields.map(({ field, message }) => ({ field, message })),
        };
      }
      return { ok: false, kind: 'failed', code: failure.data.code };
    },
  };
}
