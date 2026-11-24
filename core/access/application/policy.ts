import type { AuditField } from '@loomtiq/audit';
import { permissionKey } from '@loomtiq/auth';
import { executeWrite, type VersionedRecord, type WriteCommand } from '@loomtiq/write';
import {
  applications,
  flattenPolicyPatch,
  policyQuerySchema,
  updatePolicySchema,
  type ApplicationData,
  type PolicyView,
  type UpdatePolicyInput,
} from '@loomtiq/contracts';
import { policyEdit, policyView } from '../domain/permissions';
import { caller, guard, invalid, mapIdentity, type AdminDeps, type AdminPrincipal } from './admin';
import type { PolicyLevelData } from './identity';

const VIEW_POLICY = permissionKey(policyView);
const EDIT_POLICY = permissionKey(policyEdit);

/** One level of the policy as the write pipeline sees it: the IAM override row, at version 0 before its first save. */
interface PolicyRecord extends VersionedRecord {
  application: UpdatePolicyInput['application'];
  overrides: Record<string, number | boolean>;
  values: PolicyLevelData['values'];
}

/** The application clients a policy or a notice can target. Any signed-in user may read them. */
export function listApplications(): { data: ApplicationData[] } {
  return { data: applications.map((application) => ({ ...application })) };
}

/**
 * The policy at the customer level, or at one application, with the source of each value. The
 * organisation is the signed-in tenant: a caller cannot name another one.
 */
export async function getPolicy(
  deps: AdminDeps,
  principal: AdminPrincipal,
  query: unknown,
): Promise<{ data: PolicyView }> {
  guard(deps, principal, VIEW_POLICY);
  const parsed = policyQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  const application = parsed.data.application ?? null;
  try {
    const level = await deps.identity.readPolicy({
      organizationId: principal.auth.tenantId,
      application,
    });
    return { data: toView(application, level) };
  } catch (error) {
    throw mapIdentity(error);
  }
}

/**
 * Changes the policy at one level. `null` removes an override, so the level above applies again.
 * The write is audited with the value of each changed override before and after, and a stale
 * `version` is refused as `WRITE-003`.
 */
export async function updatePolicy(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<{ data: unknown }> {
  guard(deps, principal, EDIT_POLICY);
  return executeWrite(
    caller(deps, principal),
    policyCommand(deps, principal.auth.tenantId, principal.loginId),
    body,
  );
}

function policyCommand(
  deps: AdminDeps,
  organizationId: string,
  loginId: string,
): WriteCommand<UpdatePolicyInput, PolicyRecord> {
  return {
    module: 'access',
    entity: 'policy',
    permission: { kind: 'catalogue', key: EDIT_POLICY },
    schema: updatePolicySchema,
    expectedVersion: (input) => input.version,
    load: async (_tx, input) => {
      try {
        return toRecord(
          input.application,
          await deps.identity.readPolicy({ organizationId, application: input.application }),
        );
      } catch (error) {
        throw mapIdentity(error);
      }
    },
    write: async (session) => {
      try {
        const saved = await deps.identity.savePolicy({
          organizationId,
          application: session.input.application,
          patch: flattenPolicyPatch(session.input.values),
          expectedVersion: session.input.version,
          updatedBy: loginId,
        });
        return saved === 'conflict' ? saved : toRecord(session.input.application, saved);
      } catch (error) {
        throw mapIdentity(error);
      }
    },
    auditedRows: (session, record) => [
      {
        entity: 'policy',
        entityId: record.id,
        action: session.existing && session.existing.version > 0 ? 'update' : 'insert',
        branchId: null,
        fields: [
          { field: 'application', after: record.application },
          ...overrideChanges(session.existing?.overrides ?? {}, record.overrides),
        ],
      },
    ],
    toData: (record) => ({
      application: record.application,
      version: record.version,
      values: record.values,
    }),
  };
}

function toRecord(
  application: UpdatePolicyInput['application'],
  level: PolicyLevelData,
): PolicyRecord {
  return {
    id: level.id,
    version: level.version,
    updatedAt: level.updatedAt,
    updatedBy: level.updatedBy,
    application,
    overrides: level.overrides,
    values: level.values,
  };
}

function toView(application: UpdatePolicyInput['application'], level: PolicyLevelData): PolicyView {
  return { application, version: level.version, values: level.values };
}

/** `password.minLength` is audited as `password_min_length`: the audit trail takes lowercase snake names. */
function auditName(name: string): string {
  return name.replace(/\./g, '_').replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/** One audit field per override that was set, changed or removed. A removed override has a null `after`. */
function overrideChanges(
  before: Record<string, number | boolean>,
  after: Record<string, number | boolean>,
): AuditField[] {
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const fields: AuditField[] = [];
  for (const name of names) {
    const was = before[name];
    const now = after[name];
    if (was === now) {
      continue;
    }
    fields.push({ field: auditName(name), before: was ?? null, after: now ?? null });
  }
  return fields;
}
