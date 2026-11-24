import { z } from 'zod';
import { readOpenAuditSession } from '@loomtiq/audit';
import { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { executeWrite, stampUpdate, type WriteCaller, type WriteCommand } from '@loomtiq/write';
import { findEntitlement, updateEntitlement, type EntitlementRow } from '../../infra/repository';
import {
  entitlementFields,
  isBusinessDate,
  refineDates,
  type EntitlementInput,
} from '../domain/plan';
import { ensurePlanRow, planAuditFields } from './plan-row';

/** A platform operations person. The id is a UUID, the label is the name shown in the audit. */
export interface OperatorActor {
  readonly id: string;
  readonly label: string;
}

export interface ApplyEntitlementInput {
  readonly tenantId: string;
  readonly operator: OperatorActor;
  readonly plan: EntitlementInput;
  /**
   * Today's business date, `YYYY-MM-DD`, from whoever runs the command. A plan that starts
   * later is refused: the row holds one current plan, so a future plan cannot wait its turn.
   */
  readonly today: string;
}

const commandSchema = refineDates(
  z
    .object({
      ...entitlementFields,
      /** The version the operator expects to replace. The default row starts at 1. */
      expectedVersion: z.number().int().positive(),
      today: z.string().refine(isBusinessDate, 'Use a date as YYYY-MM-DD.'),
    })
    .strict(),
).refine((plan) => plan.validFrom <= plan.today, {
  path: ['validFrom'],
  message: 'A plan cannot start after today. Apply it on its start date.',
});

type CommandInput = z.infer<typeof commandSchema>;

/** An operator is not a tenant user. No scope narrows what they write, and the row is the tenant's alone. */
const operatorScope: ScopeResolver = {
  resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }),
};

function planValues(input: CommandInput) {
  return {
    planCode: input.planCode,
    isDefault: false,
    features: [...input.features].sort(),
    limits: input.limits,
    validFrom: input.validFrom,
    validTo: input.validTo,
    state: input.state,
  };
}

const command: WriteCommand<CommandInput, EntitlementRow> = {
  module: 'entitlement',
  entity: 'entitlement',
  // Not a catalogue key: no tenant role can hold it. Only applyEntitlement reaches this command,
  // and it always writes as an operator.
  permission: { kind: 'internal', allow: () => Promise.resolve() },
  schema: commandSchema,
  expectedVersion: (input) => input.expectedVersion,
  // A tenant with no row gets the default row first, the same one a reservation creates and
  // locks. So a plan change and a reservation always meet on one row.
  load: async (tx, input) => {
    const session = await readOpenAuditSession(tx);
    await ensurePlanRow(tx, session, input.product);
    return (await findEntitlement(tx, session.tenantId, input.product)) ?? null;
  },
  write: async (session) => {
    const current = session.existing;
    if (!current) {
      throw new Error('The plan row is loaded before it is written.');
    }
    const updated = await updateEntitlement(session.tx, current.id, current.version, {
      ...planValues(session.input),
      ...stampUpdate(session.stamp),
    });
    return updated ?? 'conflict';
  },
  auditedRows: (session, record) => [
    {
      entity: 'entitlement',
      entityId: record.id,
      action: 'update',
      branchId: null,
      fields: planAuditFields(record, session.existing),
    },
  ],
  toData: (record) => record,
};

/**
 * Writes or replaces a tenant's plan for a product. Only platform operations calls this, from
 * the command-line tool today. It runs through `executeWrite` with an `operator` actor, so it
 * is validated and audited, and a tenant has no route or permission that reaches it.
 */
export async function applyEntitlement(
  db: AppDatabase,
  input: ApplyEntitlementInput,
): Promise<EntitlementRow> {
  const auth: VerifiedAuthContext = {
    tenantId: input.tenantId,
    userId: input.operator.id,
    assignment: { level: 'corporate' },
  };
  const expectedVersion = (await currentVersion(db, auth, input.plan.product)) ?? 1;
  const caller: WriteCaller = {
    db,
    catalogue: new PermissionCatalogue(),
    resolver: operatorScope,
    auth,
    granted: new Set(),
    scope: null,
    actor: { type: 'operator', id: input.operator.id, label: input.operator.label },
  };
  const result = await executeWrite(caller, command, {
    ...input.plan,
    expectedVersion,
    today: input.today,
  });
  return result.data as EntitlementRow;
}

async function currentVersion(
  db: AppDatabase,
  auth: VerifiedAuthContext,
  product: string,
): Promise<number | null> {
  const row = await withScopedTransaction(db, auth, operatorScope, (scoped) =>
    findEntitlement(scoped, auth.tenantId, product),
  );
  return row?.version ?? null;
}
