import { z } from 'zod';
import type {
  InviteSupplierUserResult,
  RoleData,
  RolePeopleData,
  TemporaryPasswordIssue,
  UserData,
} from '@loomtiq/contracts';
import type {
  AdminListQuery,
  AdminPage,
  AdminResult,
  AssignmentPlace,
  CreatedUser,
  PermissionChoice,
  RoleAdminApi,
  UserAdminApi,
} from './admin-api';

const invitedSchema = z.object({ commandId: z.string(), loginId: z.string() });

/** Sample data for stories. Not exported from the module's index. */
const SAMPLE_USERS: readonly [string, string, string | null][] = [
  ['EMP-0001', 'Priya Nair', 'priya.nair@loomtiq.example'],
  ['EMP-0014', 'Anil Kumar', 'anil.kumar@loomtiq.example'],
  ['EMP-0021', 'Meera Shah', 'meera.shah@loomtiq.example'],
  ['EMP-0033', 'Rahul Patil', null],
  ['EMP-0040', 'Suresh Rao', 'suresh.rao@loomtiq.example'],
  ['EMP-0052', 'Kavya Iyer', 'kavya.iyer@loomtiq.example'],
  ['EMP-0057', 'Deepak Joshi', null],
  ['EMP-0063', 'Neha Sawant', 'neha.sawant@loomtiq.example'],
];

const SAMPLE_ROLES: readonly [string, string, number][] = [
  ['administrator', 'Administrator', 2],
  ['branch-accountant', 'Branch accountant', 8],
  ['finance-controller', 'Finance controller', 2],
  ['plant-supervisor', 'Plant supervisor', 5],
  ['purchase-officer', 'Purchase officer', 6],
  ['stores-clerk', 'Stores clerk', 11],
];

function id(prefix: string, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${prefix}${String(index).padStart(12 - prefix.length, '0')}`;
}

function role(index: number): RoleData {
  const [code, name, userCount] = SAMPLE_ROLES[index] ?? ['role', 'Role', 0];
  return {
    id: id('a0', index),
    code,
    name,
    active: true,
    version: 1,
    updatedAt: '2026-11-12T04:35:00.000Z',
    permissionKeys: [],
    userCount,
  };
}

function user(index: number): UserData {
  const [employeeCode, displayName, email] = SAMPLE_USERS[index] ?? ['DEMO', 'User', null];
  const branchAccountant = role(1);
  const storesClerk = role(5);
  return {
    id: id('b0', index),
    employeeCode,
    email,
    displayName,
    active: true,
    version: 1,
    updatedAt: `2026-11-${String(10 + index).padStart(2, '0')}T04:35:00.000Z`,
    assignments: [
      {
        id: id('c0', index * 2),
        level: 'branch',
        roleId: branchAccountant.id,
        roleCode: branchAccountant.code,
        roleName: branchAccountant.name,
        branchId: '0199b2a0-7c31-7abc-8def-b00000000001',
        companyId: null,
        unitId: null,
        unitLevel: null,
        unitCode: null,
        unitName: null,
      },
      {
        id: id('c0', index * 2 + 1),
        level: 'branch',
        roleId: storesClerk.id,
        roleCode: storesClerk.code,
        roleName: storesClerk.name,
        branchId: '0199b2a0-7c31-7abc-8def-b00000000002',
        companyId: null,
        unitId: null,
        unitLevel: null,
        unitCode: null,
        unitName: null,
      },
    ],
    userClass: 'BR',
    defaultBranchId: null,
    accessState: 'active',
    lastSignInAt: null,
    employee: null,
  };
}

function page<T>(rows: T[], query: AdminListQuery, inactiveCount = 0): AdminPage<T> {
  const start = (query.page - 1) * query.pageSize;
  return {
    rows: query.status === 'active' ? rows.slice(start, start + query.pageSize) : [],
    total: query.status === 'active' ? rows.length : inactiveCount,
    activeCount: rows.length,
    inactiveCount,
  };
}

const ISSUED: TemporaryPasswordIssue = {
  temporaryPassword: 'Kf7#mQ2vL9pw',
  expiresAt: '2026-11-25T05:12:00.000Z',
};

/** An in-memory user and role directory for stories. Writes succeed and change nothing else. */
export class MemoryAdminApi implements UserAdminApi, RoleAdminApi {
  readonly users = SAMPLE_USERS.map((_, index) => user(index));
  readonly roles = SAMPLE_ROLES.map((_, index) => role(index));
  private readonly invited = new Map<string, { body: string; result: InviteSupplierUserResult }>();

  /** `permissions` is the catalogue the role matrix draws. */
  constructor(private readonly permissions: PermissionChoice[] = []) {}

  async listUsers(query: AdminListQuery): Promise<AdminResult<AdminPage<UserData>>> {
    const search = query.search?.toLowerCase();
    const rows = search
      ? this.users.filter(
          (row) =>
            row.displayName.toLowerCase().includes(search) ||
            row.employeeCode.toLowerCase().includes(search),
        )
      : this.users;
    return { ok: true, data: page(rows, query, 3) };
  }

  async getUser(userId: string): Promise<AdminResult<UserData>> {
    const found = this.users.find((row) => row.id === userId);
    return found
      ? { ok: true, data: found }
      : { ok: false, failure: { code: 'WRITE-002', message: 'Not found.' } };
  }

  async listRoles(query: AdminListQuery): Promise<AdminResult<AdminPage<RoleData>>> {
    return { ok: true, data: page(this.roles, query) };
  }

  async listPlaces(): Promise<AdminResult<AssignmentPlace[]>> {
    const company = {
      companyId: '0199b2a0-7c31-7abc-8def-d00000000001',
      companyName: 'Demo Industries',
    };
    return {
      ok: true,
      data: [
        { id: '0199b2a0-7c31-7abc-8def-b00000000001', code: 'RIV', name: 'Riverside plant', ...company },
        {
          id: '0199b2a0-7c31-7abc-8def-b00000000002',
          code: 'SAT',
          name: 'Oakdale dyeing unit',
          ...company,
        },
        {
          id: '0199b2a0-7c31-7abc-8def-b00000000003',
          code: 'LKS',
          name: 'Lakeside plant',
          ...company,
        },
      ],
    };
  }

  async createUser(): Promise<AdminResult<CreatedUser>> {
    const first = this.users[0];
    if (!first) {
      return { ok: false, failure: { code: 'WRITE-001', message: 'No sample user.' } };
    }
    return { ok: true, data: { user: first, issued: ISSUED } };
  }

  async resetPassword(): Promise<AdminResult<TemporaryPasswordIssue | null>> {
    return { ok: true, data: ISSUED };
  }

  /** Answers as the API does: the first call of a command issues a password, a repeat does not. */
  async inviteSupplierUser(body: unknown): Promise<AdminResult<InviteSupplierUserResult>> {
    const sent = invitedSchema.safeParse(body);
    if (!sent.success) {
      return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
    }
    const text = JSON.stringify(body);
    const earlier = this.invited.get(sent.data.commandId);
    if (earlier) {
      return earlier.body === text
        ? { ok: true, ['data']: { ...earlier.result, issued: null } }
        : {
            ok: false,
            failure: {
              code: 'idempotency_conflict',
              message: 'This command id was already used with different content.',
            },
          };
    }
    const result = {
      commandId: sent.data.commandId,
      userId: id('c0', this.invited.size + 1),
      loginId: sent.data.loginId,
      issued: ISSUED,
    };
    this.invited.set(sent.data.commandId, { body: text, result });
    return { ok: true, ['data']: result };
  }

  async updateUser(userId: string): Promise<AdminResult<UserData>> {
    return this.getUser(userId);
  }

  async deactivateUser(userId: string): Promise<AdminResult<UserData>> {
    return this.getUser(userId);
  }

  async reactivateUser(userId: string): Promise<AdminResult<UserData>> {
    return this.getUser(userId);
  }

  async getRole(roleId: string): Promise<AdminResult<RoleData>> {
    const found = this.roles.find((row) => row.id === roleId);
    return found
      ? { ok: true, data: found }
      : { ok: false, failure: { code: 'WRITE-002', message: 'Not found.' } };
  }

  async listRolePeople(): Promise<AdminResult<RolePeopleData>> {
    return {
      ok: true,
      data: {
        total: 8,
        people: this.users.slice(0, 5).map((row) => ({
          id: row.id,
          displayName: row.displayName,
          employeeCode: row.employeeCode,
        })),
      },
    };
  }

  async listPermissions(): Promise<AdminResult<PermissionChoice[]>> {
    return { ok: true, data: this.permissions };
  }

  async createRole(): Promise<AdminResult<RoleData>> {
    const first = this.roles[0];
    return first
      ? { ok: true, data: first }
      : { ok: false, failure: { code: 'WRITE-001', message: 'No sample role.' } };
  }

  async updateRole(roleId: string): Promise<AdminResult<RoleData>> {
    return this.getRole(roleId);
  }

  async deactivateRole(roleId: string): Promise<AdminResult<RoleData>> {
    return this.getRole(roleId);
  }

  async reactivateRole(roleId: string): Promise<AdminResult<RoleData>> {
    return this.getRole(roleId);
  }
}
