import {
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

/** Reads an API answer: `data` on success, or the write failure envelope. */
export async function readResult<T>(response: Response): Promise<AdminResult<T>> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (response.ok && isRecord(body) && 'data' in body) {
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

/** The issued password sits beside `data` in the body. It is read here and kept nowhere else. */
async function readIssued(response: Response): Promise<TemporaryPasswordIssue | null> {
  try {
    const body: unknown = await response.clone().json();
    const parsed = isRecord(body) ? temporaryPasswordIssueSchema.safeParse(body.issued) : null;
    return parsed?.success ? parsed.data : null;
  } catch {
    return null;
  }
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
      const result = await readResult<UserData>(response);
      if (!result.ok) {
        return result;
      }
      const issued = await readIssued(response);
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
      const result = await readResult<unknown>(response);
      if (!result.ok) {
        return result;
      }
      const issued = await readIssued(response);
      if (!issued) {
        return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
      }
      return { ok: true, data: issued };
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
