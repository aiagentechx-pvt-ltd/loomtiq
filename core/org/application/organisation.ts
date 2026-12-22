import { listRecordHistory } from '@loomtiq/audit';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  executeWrite,
  isUniqueViolation,
  WriteError,
  WriteErrorCode,
  type AuditedRow,
  type WriteCaller,
  type WriteCommand,
} from '@loomtiq/write';
import {
  createOrganisationSchema,
  organisationAlreadyExists,
  organisationSchema,
  updateOrganisationSchema,
  type CreateOrganisationInput,
  type OrganisationData,
  type UpdateOrganisationInput,
} from '@loomtiq/contracts';
import { organisationEdit, organisationSave } from '../domain/permissions';
import {
  findOrganisation,
  insertOrganisation,
  listVisibleBranchLabels,
  updateOrganisationName,
  type BranchLabel,
  type OrganisationRecord,
} from '../infra/repository';
import type { OrgCaller } from './records';
import type { OrgWriteDeps } from './writes';

interface OrganisationView extends OrganisationRecord {
  createdByLabel: string;
  updatedByLabel: string;
}

const SAVE = permissionKey(organisationSave);
const EDIT = permissionKey(organisationEdit);

export async function readOrganisation(caller: OrgCaller): Promise<OrganisationData | null> {
  assertCorporate(caller.auth, 'master-data.organisation.view');
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const row = await findOrganisation(tx);
    return row ? organisationSchema.parse(toData(await withLabels(tx, row))) : null;
  });
}

export async function readOrganisationLabel(caller: OrgCaller): Promise<{ name: string | null }> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const row = await findOrganisation(tx);
    return { name: row?.name ?? null };
  });
}

/** Any signed-in user: the names of the branches in their own scope, for the header and My Home. */
export async function readBranchLabels(caller: OrgCaller): Promise<{ branches: BranchLabel[] }> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => ({
    branches: await listVisibleBranchLabels(tx),
  }));
}

export async function createOrganisation(
  deps: OrgWriteDeps,
  body: unknown,
): Promise<{ data: OrganisationData }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await caller(deps), createCommand(), body);
  return { data: organisationSchema.parse(result.data) };
}

export async function updateOrganisation(
  deps: OrgWriteDeps,
  body: unknown,
): Promise<{ data: OrganisationData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await caller(deps), updateCommand(), body);
  return { data: organisationSchema.parse(result.data) };
}

function assertCorporate(auth: VerifiedAuthContext, permission: string): void {
  if (auth.assignment.level !== 'corporate') {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${permission}.`);
  }
}

async function caller(deps: OrgWriteDeps): Promise<WriteCaller> {
  const scope = await deps.resolver.resolve(deps.auth);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: deps.auth,
    granted: deps.granted,
    scope,
    actor: deps.actor,
  };
}

function createCommand(): WriteCommand<CreateOrganisationInput, OrganisationView> {
  return {
    module: 'org',
    entity: 'organisation',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createOrganisationSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const existing = await findOrganisation(session.tx);
      if (existing) {
        throw alreadyExists();
      }
      try {
        const row = await insertOrganisation(session.tx, {
          id: uuidv7(),
          code: session.input.code,
          name: session.input.name,
          stamp: session.stamp,
        });
        return viewOf(row, session.actor.label, session.actor.label);
      } catch (error) {
        throw mappedUnique(error);
      }
    },
    auditedRows: (_session, record) => [audit(null, record, 'insert')],
    toData,
  };
}

function updateCommand(): WriteCommand<UpdateOrganisationInput, OrganisationView> {
  return {
    module: 'org',
    entity: 'organisation',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateOrganisationSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      const row = await findOrganisation(tx);
      return row ? withLabels(tx, row) : null;
    },
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      try {
        const row = await updateOrganisationName(
          session.tx,
          session.existing,
          session.input.name,
          session.stamp,
        );
        if (row === 'conflict') {
          return 'conflict';
        }
        return viewOf(row, session.existing.createdByLabel, session.actor.label);
      } catch (error) {
        throw mappedUnique(error);
      }
    },
    auditedRows: (session, record) => [audit(session.existing, record, 'update')],
    toData,
  };
}

function viewOf(
  row: OrganisationRecord,
  createdByLabel: string,
  updatedByLabel: string,
): OrganisationView {
  return { ...row, createdByLabel, updatedByLabel };
}

async function withLabels(tx: AppDatabase, row: OrganisationRecord): Promise<OrganisationView> {
  const page = await listRecordHistory(
    tx,
    { module: 'org', entity: 'organisation', entityId: row.id, limit: 100 },
    [],
  );
  const named = page.items.filter((item) => item.fieldName === 'code' || item.fieldName === 'name');
  const newest = named[0];
  const oldest = named[named.length - 1];
  return viewOf(row, oldest?.actorLabel ?? row.createdBy, newest?.actorLabel ?? row.updatedBy);
}

function toData(record: OrganisationView): OrganisationData {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    createdBy: record.createdByLabel,
    updatedAt: record.updatedAt.toISOString(),
    updatedBy: record.updatedByLabel,
  };
}

function audit(
  before: OrganisationView | null,
  after: OrganisationView,
  action: 'insert' | 'update',
): AuditedRow {
  return {
    entity: 'organisation',
    entityId: after.id,
    action,
    branchId: null,
    fields: [
      { field: 'code', before: before?.code, after: after.code },
      { field: 'name', before: before?.name, after: after.name },
    ],
  };
}

function alreadyExists(field?: 'code' | 'name'): WriteError {
  return new WriteError(WriteErrorCode.invalid, organisationAlreadyExists, {
    fields: field ? [{ field, message: organisationAlreadyExists }] : undefined,
  });
}

function mappedUnique(error: unknown): unknown {
  if (!isUniqueViolation(error)) {
    return error;
  }
  const constraint = constraintOf(error);
  if (constraint === 'organisation_tenant_code_lower_uidx') {
    return alreadyExists('code');
  }
  if (constraint === 'organisation_tenant_name_lower_uidx') {
    return alreadyExists('name');
  }
  return alreadyExists();
}

function constraintOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const record = current as { constraint?: unknown; message?: unknown; cause?: unknown };
    if (typeof record.constraint === 'string') {
      return record.constraint;
    }
    if (typeof record.message === 'string') {
      const match = /"(organisation_[a-z_]+)"/.exec(record.message);
      if (match?.[1]) {
        return match[1];
      }
    }
    current = current instanceof Error ? current.cause : record.cause;
  }
  return undefined;
}
