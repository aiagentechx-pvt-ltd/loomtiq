import { z } from 'zod';
import type { AuditField } from '@loomtiq/audit';
import { permissionKey, type PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  verifiedAuthOnly,
  type ResolvedScope,
  type ScopeResolver,
  type UntrustedRequestScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import {
  executeWrite,
  type AuditedRow,
  type VersionedRecord,
  type WriteCaller,
  type WriteCommand,
} from '@loomtiq/write';
import type { ActiveFocus, AssignmentRow } from '../domain/selection';
import { withAccessTransaction } from '../infra/transaction';
import {
  bootstrapOwner,
  countUsers,
  findRole,
  findUser,
  listAssignments,
  permissionKeys,
  replaceGrants,
  saveActiveIfVersion,
  saveRoleNameIfVersion,
  type BranchLabel,
  type RoleRecord,
  type UserRecord,
} from '../infra/repository';

export interface GrantDeps {
  db: AppDatabase;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  runtime: { bootstrapOwner: boolean };
}

interface BootstrapRecord extends VersionedRecord {
  userId: string;
  grants: { id: string; permissionKey: string }[];
  assignmentId: string;
}

/** The first user is no longer the only user, or development bootstrap is off. */
export class BootstrapNotNeeded extends Error {
  constructor() {
    super('The owner role was not granted.');
    this.name = 'BootstrapNotNeeded';
  }
}

const emptyBody = z.object({});

const versionBody = z.object({
  version: z.number().int().positive(),
});

/**
 * Development owner grant. The permission step re-checks the first-user rule
 * inside the write transaction. The user has no catalogue grant yet.
 */
export async function grantBootstrapOwner(
  deps: GrantDeps,
  identity: { tenantId: string; userId: string; loginId: string },
  request?: UntrustedRequestScope,
): Promise<void> {
  const auth = verifiedAuthOnly(
    { tenantId: identity.tenantId, userId: identity.userId, assignment: { level: 'corporate' } },
    request,
  );
  const command: WriteCommand<z.infer<typeof emptyBody>, BootstrapRecord> = {
    module: 'access',
    entity: 'role',
    permission: {
      kind: 'internal',
      allow: async (tx, signedIn) => {
        if (!deps.runtime.bootstrapOwner) {
          throw new BootstrapNotNeeded();
        }
        const population = await countUsers(tx);
        const assignments = await listAssignments(tx, signedIn.userId);
        if (population !== 1 || assignments.length !== 0) {
          throw new BootstrapNotNeeded();
        }
      },
    },
    schema: emptyBody,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const created = await bootstrapOwner(session.tx, {
        tenantId: session.auth.tenantId,
        userId: session.auth.userId,
        catalogue: deps.catalogue,
        stamp: {
          actorId: session.stamp.actorId,
          at: session.stamp.at,
          version: session.stamp.version,
        },
      });
      const record: BootstrapRecord = {
        id: created.roleId,
        version: session.stamp.version,
        updatedAt: session.stamp.at,
        updatedBy: session.stamp.actorId,
        userId: session.auth.userId,
        grants: created.grants,
        assignmentId: created.assignmentId,
      };
      return record;
    },
    auditedRows: (_session, record) => bootstrapRows(record),
    toData: (record) => ({ id: record.id, version: record.version }),
  };
  await executeWrite(
    caller(deps, auth, identity.loginId, new Set(), { branchIds: [], companyIds: [] }, request),
    command,
    {},
  );
}

interface OwnerTopUpRecord extends RoleRecord {
  before: string[];
  after: string[];
  grants: { id: string; permissionKey: string }[];
}

/**
 * Development only. The owner grant is written once, so permissions that ship
 * later never reach it. At sign-in, add every grantable key the owner role
 * lacks. Does nothing when the user holds no corporate owner role or the role
 * is complete.
 */
export async function topUpBootstrapOwner(
  deps: GrantDeps,
  identity: { tenantId: string; userId: string; loginId: string },
  assignments: readonly AssignmentRow[],
  request?: UntrustedRequestScope,
): Promise<void> {
  if (!deps.runtime.bootstrapOwner) {
    return;
  }
  const corporate = { level: 'corporate' } as const;
  const wanted = deps.catalogue.grantable().map((permission) => permissionKey(permission));
  const current = await withAccessTransaction(
    deps.db,
    identity,
    deps.resolver,
    async (tx) => {
      for (const assignment of assignments.filter((row) => row.level === 'corporate')) {
        const found = await findRole(tx, assignment.roleId);
        if (found?.code === 'owner' && found.active) {
          const held = await permissionKeys(tx, found.id);
          return { role: found, missing: wanted.filter((key) => !held.has(key)) };
        }
      }
      return null;
    },
    { request, assignment: corporate },
  );
  if (!current || current.missing.length === 0) {
    return;
  }
  const roleId = current.role.id;
  const auth = verifiedAuthOnly(
    { tenantId: identity.tenantId, userId: identity.userId, assignment: corporate },
    request,
  );
  const command: WriteCommand<z.infer<typeof versionBody>, OwnerTopUpRecord> = {
    module: 'access',
    entity: 'role',
    permission: {
      kind: 'internal',
      allow: async (tx, signedIn) => {
        const rows = await listAssignments(tx, signedIn.userId);
        const owns = rows.some((row) => row.level === 'corporate' && row.roleId === roleId);
        const found = await findRole(tx, roleId);
        if (!deps.runtime.bootstrapOwner || !owns || found?.code !== 'owner') {
          throw new BootstrapNotNeeded();
        }
      },
    },
    schema: versionBody,
    expectedVersion: (body) => body.version,
    load: async (tx) => {
      const found = await findRole(tx, roleId);
      if (!found) {
        return null;
      }
      const held = await permissionKeys(tx, found.id);
      return { ...found, before: [...held].sort(), after: [], grants: [] };
    },
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      const held = new Set(session.existing.before);
      const keys = [...new Set([...held, ...wanted])].sort();
      const saved = await saveRoleNameIfVersion(
        session.tx,
        session.existing,
        session.existing.name,
        session.stamp,
      );
      if (!saved) {
        return 'conflict';
      }
      const changes = await replaceGrants(session.tx, saved.id, keys, session.stamp);
      return {
        ...saved,
        before: session.existing.before,
        after: keys,
        grants: changes.inserted,
      };
    },
    auditedRows: (_session, record) => [
      {
        entity: 'role',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [{ field: 'permission_keys', before: record.before, after: record.after }],
      },
      ...record.grants.map(
        (grant): AuditedRow => ({
          entity: 'role_permission',
          entityId: grant.id,
          action: 'insert',
          branchId: null,
          outcome: 'created',
          fields: [{ field: 'permission_key', after: grant.permissionKey }],
        }),
      ),
    ],
    toData: (record) => ({ id: record.id, version: record.version }),
  };
  try {
    await executeWrite(
      caller(deps, auth, identity.loginId, new Set(), { branchIds: [], companyIds: [] }, request),
      command,
      { version: current.role.version },
    );
  } catch (error) {
    if (!(error instanceof BootstrapNotNeeded)) {
      throw error;
    }
  }
}

/** Explicit branch switch. Automatic re-derive does not come through here. */
export async function grantScopeSwitch(
  deps: GrantDeps,
  input: {
    auth: VerifiedAuthContext;
    granted: ReadonlySet<string>;
    scope: ResolvedScope | null;
    loginId: string;
    expectedVersion: number;
    focus: ActiveFocus;
    /** The branch's code and name, read for the user, to keep as the last branch. */
    label?: BranchLabel | null;
    request?: UntrustedRequestScope;
  },
): Promise<void> {
  const auth = verifiedAuthOnly(input.auth, input.request);
  await executeWrite(
    caller(deps, auth, input.loginId, input.granted, input.scope, input.request),
    {
      module: 'access',
      entity: 'app_user',
      permission: { kind: 'authenticated' },
      schema: versionBody,
      expectedVersion: (body) => body.version,
      load: async (tx) => findUser(tx, auth.userId),
      write: async (session) => {
        if (!session.existing) {
          return 'conflict';
        }
        const saved = await saveActiveIfVersion(
          session.tx,
          session.existing,
          input.focus,
          {
            actorId: session.stamp.actorId,
            at: session.stamp.at,
            version: session.stamp.version,
          },
          input.label ?? null,
        );
        return saved ?? 'conflict';
      },
      auditedRows: (session, record) => [focusAudit(session.existing, record, input.focus)],
      toData: (record) => ({
        id: record.id,
        version: record.version,
        updatedAt: record.updatedAt.toISOString(),
      }),
    },
    { version: input.expectedVersion },
  );
}

function caller(
  deps: GrantDeps,
  auth: VerifiedAuthContext,
  loginId: string,
  granted: ReadonlySet<string>,
  scope: ResolvedScope | null,
  request: UntrustedRequestScope | undefined,
): WriteCaller {
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth,
    granted,
    scope,
    actor: { type: 'user', id: auth.userId, label: loginId },
    request,
  };
}

function bootstrapRows(record: BootstrapRecord): readonly AuditedRow[] {
  const role: AuditedRow = {
    entity: 'role',
    entityId: record.id,
    action: 'insert',
    branchId: null,
    outcome: 'created',
    fields: [
      { field: 'code', after: 'owner' },
      { field: 'name', after: 'Owner' },
    ],
  };
  const grants = record.grants.map((grant): AuditedRow => ({
    entity: 'role_permission',
    entityId: grant.id,
    action: 'insert',
    branchId: null,
    outcome: 'created',
    fields: [
      { field: 'role_id', after: record.id },
      { field: 'permission_key', after: grant.permissionKey },
    ],
  }));
  const assignment: AuditedRow = {
    entity: 'scope_assignment',
    entityId: record.assignmentId,
    action: 'insert',
    branchId: null,
    outcome: 'created',
    fields: [
      { field: 'level', after: 'corporate' },
      { field: 'user_id', after: record.userId },
      { field: 'role_id', after: record.id },
    ],
  };
  return [role, ...grants, assignment];
}

function focusAudit(before: UserRecord | null, after: UserRecord, focus: ActiveFocus): AuditedRow {
  const fields: AuditField[] = [
    { field: 'active_level', before: before?.focus.level ?? null, after: focus.level },
    { field: 'active_branch_id', before: before?.focus.branchId ?? null, after: focus.branchId },
    { field: 'active_company_id', before: before?.focus.companyId ?? null, after: focus.companyId },
  ];
  return {
    entity: 'app_user',
    entityId: after.id,
    action: 'update',
    branchId: null,
    outcome: 'updated',
    fields,
  };
}
