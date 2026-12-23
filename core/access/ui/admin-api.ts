import type {
  InviteSupplierUserResult,
  RoleData,
  RolePeopleData,
  TemporaryPasswordIssue,
  UserData,
} from '@loomtiq/contracts';

/** One page of the access directory. Both tab counts come from the same call. */
export interface AdminPage<T> {
  rows: T[];
  total: number;
  activeCount: number;
  inactiveCount: number;
}

export interface AdminListQuery {
  status: 'active' | 'inactive';
  search?: string;
  page: number;
  pageSize: 25 | 50 | 100;
  sortField: string;
  sortDirection: 'asc' | 'desc';
}

export interface AdminFailure {
  code: string;
  message: string;
  fields?: readonly { field: string; message: string }[];
  conflict?: {
    version: number;
    changedBy: { type: 'user' | 'integration' | 'system' | 'operator'; displayName: string };
    changedAt: string;
    server: unknown;
  };
}

export type AdminResult<T> = { ok: true; data: T } | { ok: false; failure: AdminFailure };

/** One catalogue entry: a screen's action, with where the screen sits in the matrix. */
export interface PermissionChoice {
  key: string;
  label: string;
  module: string;
  menu: string;
  action: string;
  group: 'master' | 'transaction' | 'report' | 'setup';
  moduleLabel: string;
  menuLabel: string;
}

/** A new user, and the temporary password the desk shows once. */
export interface CreatedUser {
  user: UserData;
  issued: TemporaryPasswordIssue;
}

/**
 * A branch the administrator can assign, with its company: `GET
 * /master-data/organisation/branch-labels`. The company picker lists the distinct companies.
 */
export interface AssignmentPlace {
  id: string;
  code: string;
  name: string;
  companyId: string;
  companyName: string;
}

export interface UserAdminApi {
  listUsers(query: AdminListQuery): Promise<AdminResult<AdminPage<UserData>>>;
  getUser(id: string): Promise<AdminResult<UserData>>;
  listRoles(query: AdminListQuery): Promise<AdminResult<AdminPage<RoleData>>>;
  /** Branches and companies for the role-assignment pickers. */
  listPlaces(): Promise<AdminResult<AssignmentPlace[]>>;
  createUser(body: unknown): Promise<AdminResult<CreatedUser>>;
  /** Null when the same command was answered before: the password is shown once. */
  resetPassword(id: string, body: unknown): Promise<AdminResult<TemporaryPasswordIssue | null>>;
  /** A buyer invites a person at a supplier. A repeat of the same command returns `issued: null`. */
  inviteSupplierUser(body: unknown): Promise<AdminResult<InviteSupplierUserResult>>;
  updateUser(id: string, body: unknown): Promise<AdminResult<UserData>>;
  deactivateUser(id: string, body: unknown): Promise<AdminResult<UserData>>;
  reactivateUser(id: string, body: unknown): Promise<AdminResult<UserData>>;
}

export interface RoleAdminApi {
  listRoles(query: AdminListQuery): Promise<AdminResult<AdminPage<RoleData>>>;
  getRole(id: string): Promise<AdminResult<RoleData>>;
  /** The people a change to the role reaches. */
  listRolePeople(id: string): Promise<AdminResult<RolePeopleData>>;
  listPermissions(): Promise<AdminResult<PermissionChoice[]>>;
  createRole(body: unknown): Promise<AdminResult<RoleData>>;
  updateRole(id: string, body: unknown): Promise<AdminResult<RoleData>>;
  deactivateRole(id: string, body: unknown): Promise<AdminResult<RoleData>>;
  reactivateRole(id: string, body: unknown): Promise<AdminResult<RoleData>>;
}
