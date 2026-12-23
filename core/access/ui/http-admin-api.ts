import {
  inviteSupplierUserResultSchema,
  resetPasswordResultSchema,
  supplierUserPaths,
  temporaryPasswordIssueSchema,
  type RoleData,
  type RolePeopleData,
  type TemporaryPasswordIssue,
  type UserData,
} from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type {
  AdminFailure,
  CreatedUser,
  AdminListQuery,
  AdminPage,
  AdminResult,
  AssignmentPlace,
  PermissionChoice,
  RoleAdminApi,
  UserAdminApi,
} from './admin-api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function bodyOf(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function resultOf<T>(ok: boolean, body: unknown): AdminResult<T> {
  if (ok && isRecord(body) && 'data' in body) {
    return { ok: true, data: body.data as T };
  }
  const parsed = writeFailureSchema.safeParse(body);
  if (parsed.success) {
    const failure: AdminFailure = {
      code: parsed.data.code,
      message: parsed.data.message,
      fields: parsed.data.fields,
      conflict: parsed.data.conflict,
    };
    return { ok: false, failure };
  }
  return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
}

/** Reads an API answer: `data` on success, or the write failure envelope. */
export async function readResult<T>(response: Response): Promise<AdminResult<T>> {
  return resultOf<T>(response.ok, await bodyOf(response));
}

/** The issued password sits beside `data` in the body. It is read here and kept nowhere else. */
function issuedIn(body: unknown): TemporaryPasswordIssue | null {
  const parsed = isRecord(body) ? temporaryPasswordIssueSchema.safeParse(body.issued) : null;
  return parsed?.success ? parsed.data : null;
}

function queryString(query: AdminListQuery): string {
  const params = new URLSearchParams({
    status: query.status,
    page: String(query.page),
    pageSize: String(query.pageSize),
    sortField: query.sortField,
    sortDirection: query.sortDirection,
  });
  if (query.search) {
    params.set('search', query.search);
  }
  return params.toString();
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  return fetch(path, { ...init, credentials: 'same-origin' });
}

/** Browser client for the access admin routes. Screens talk to the port, not to fetch. */
export function createHttpAdminApi(): UserAdminApi & RoleAdminApi {
  return {
    async listUsers(query) {
      return readResult<AdminPage<UserData>>(await send(`/access/users?${queryString(query)}`));
    },
    async getUser(id) {
      return readResult<UserData>(await send(`/access/users/${id}`));
    },
    async listPlaces() {
      const result = await readResult<{ branches: AssignmentPlace[] }>(
        await send('/master-data/organisation/branch-labels'),
      );
      return result.ok ? { ok: true, data: result.data.branches } : result;
    },
    async createUser(body) {
      const response = await send('/access/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const answer = await bodyOf(response);
      const result = resultOf<UserData>(response.ok, answer);
      if (!result.ok) {
        return result;
      }
      const issued = issuedIn(answer);
      if (!issued) {
        return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
      }
      const created: CreatedUser = { user: result.data, issued };
      return { ok: true, data: created };
    },
    async resetPassword(id, body) {
      const response = await send(`/access/users/${id}/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const answer = await bodyOf(response);
      const result = resultOf<unknown>(response.ok, answer);
      if (!result.ok) {
        return result;
      }
      const reset = resetPasswordResultSchema.safeParse(answer);
      if (!reset.success) {
        return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
      }
      return { ok: true, data: reset.data.issued };
    },
    async inviteSupplierUser(body) {
      const response = await send(supplierUserPaths.invite, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      // The result is the body itself, with `issued` inside it, not under `data`.
      const answer = await bodyOf(response);
      const sent = inviteSupplierUserResultSchema.safeParse(answer);
      return sent.success
        ? { ok: true, ['data']: sent.data }
        : resultOf<never>(response.ok, answer);
    },
    async updateUser(id, body) {
      return readResult<UserData>(
        await send(`/access/users/${id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
    async deactivateUser(id, body) {
      return readResult<UserData>(
        await send(`/access/users/${id}/deactivate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
    async reactivateUser(id, body) {
      return readResult<UserData>(
        await send(`/access/users/${id}/reactivate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
    async listRoles(query) {
      return readResult<AdminPage<RoleData>>(await send(`/access/roles?${queryString(query)}`));
    },
    async getRole(id) {
      return readResult<RoleData>(await send(`/access/roles/${id}`));
    },
    async listRolePeople(id) {
      return readResult<RolePeopleData>(await send(`/access/roles/${id}/people`));
    },
    async listPermissions() {
      return readResult<PermissionChoice[]>(await send('/access/permissions'));
    },
    async createRole(body) {
      return readResult<RoleData>(
        await send('/access/roles', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
    async updateRole(id, body) {
      return readResult<RoleData>(
        await send(`/access/roles/${id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
    async deactivateRole(id, body) {
      return readResult<RoleData>(
        await send(`/access/roles/${id}/deactivate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
    async reactivateRole(id, body) {
      return readResult<RoleData>(
        await send(`/access/roles/${id}/reactivate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
  };
}
