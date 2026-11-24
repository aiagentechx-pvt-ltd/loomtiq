import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { ScopedRecordNotFoundError, withScopedTransaction } from '@loomtiq/tenancy';
import { executeWrite, stripClientScope, WriteError, type WriteCommand } from '@loomtiq/write';
import { listBranchCompanyOptions, listBranches, readBranch, readCompany } from '@loomtiq/org';
import {
  createEmployeeBodySchema,
  employeeAlreadyExists,
  employeeCompanyRequired,
  employeeBranchInactive,
  employeeBranchOutsideCompany,
  employeeCompanyInactive,
  employeeListQuerySchema,
  employeeListSchema,
  employeeOptionsSchema,
  employeeSchema,
  ownEmploymentSource,
  setEmployeeStatusSchema,
  updateEmployeeBodySchema,
  type CreateEmployeeBody,
  type EmployeeData,
  type EmployeeListData,
  type EmployeeOptions,
  type SetEmployeeStatusInput,
  type UpdateEmployeeBody,
} from '@loomtiq/contracts';
import { assertStatusChange } from '../domain/rules';
import { employeeEdit, employeeSave, employeeStatusEdit } from '../domain/permissions';
import {
  findEmployeeByCode,
  findVisibleEmployeeByCode,
  insertEmployee,
  listVisibleEmployees,
  updateEmployeeProfile,
  type EmploymentEventRecord,
  type SeparationRecord,
} from '../infra/repository';
import { employeeRow, eventRow, separationRow } from './audit';
import { assertCan, orgCaller, writeCaller, type WorkforceCaller, type WorkforceWriteDeps } from './deps';
import { enforce, invalidField, isConstraintViolation, notFound } from './errors';
import { exitPolicyFor } from './exit-policy';
import { changeStatus } from './status';
import { loadView, toData, viewOf, type EmployeeView } from './view';

const SAVE = permissionKey(employeeSave);
const EDIT = permissionKey(employeeEdit);
const STATUS = permissionKey(employeeStatusEdit);

/** A status change and the outbox row it wrote, so the audit step can name both. */
type StatusRecord = EmployeeView & {
  event?: EmploymentEventRecord;
  superseded?: { before: SeparationRecord; after: SeparationRecord };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE_CONSTRAINT = 'employee_tenant_code_lower_uidx';

function policyOf(caller: WorkforceCaller, tx: AppDatabase) {
  return (caller.exitPolicy ?? exitPolicyFor)(tx, caller.auth.tenantId);
}

export async function listEmployees(caller: WorkforceCaller, query: unknown): Promise<EmployeeListData> {
  const parsed = employeeListQuerySchema.parse(query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const policy = await policyOf(caller, tx);
    const page = await listVisibleEmployees(tx, parsed);
    return employeeListSchema.parse({
      rows: page.rows.map((row) =>
        toData(viewOf(row.employee, row.separation, row.accessRequest, policy)),
      ),
      total: page.total,
      activeCount: page.activeCount,
      inactiveCount: page.inactiveCount,
    });
  });
}

export async function readEmployeeByCode(
  caller: WorkforceCaller,
  code: string,
): Promise<EmployeeData | null> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const record = await findVisibleEmployeeByCode(tx, code);
    if (!record) {
      return null;
    }
    return employeeSchema.parse(toData(await loadView(tx, record, await policyOf(caller, tx))));
  });
}

/**
 * Companies and branches the caller may pick, for the employee form. Read
 * through org's public surface. Active ones only.
 */
export async function listEmployeeOptions(caller: WorkforceCaller): Promise<EmployeeOptions> {
  const org = orgCaller(caller);
  const companies = (await listBranchCompanyOptions(org)).rows;
  const branches: EmployeeOptions['branches'] = [];
  for (const company of companies) {
    for (let page = 1; ; page += 1) {
      const result = await listBranches(org, {
        companyId: company.id,
        status: 'active',
        page,
        pageSize: 100,
      });
      branches.push(
        ...result.rows.map((row) => ({
          id: row.id,
          code: row.code,
          name: row.name,
          companyId: row.companyId,
        })),
      );
      if (result.rows.length < 100) {
        break;
      }
    }
  }
  return employeeOptionsSchema.parse({ companies, branches });
}

export async function createEmployee(
  deps: WorkforceWriteDeps,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  const companyId = readCompanyId(body);
  // The company and branch are read before the write opens its transaction, not
  // inside it: org's reads take their own connection, and a pool that is busy
  // with writes would then wait on itself. The trade-off is a snapshot: a branch
  // deactivated between this read and the commit is not caught. The next edit is.
  const parsed = createEmployeeBodySchema.safeParse(stripClientScope(body));
  if (parsed.success) {
    await assertCan(deps, SAVE);
    await assertOrgRefs(
      deps,
      { companyId, homeBranchId: parsed.data.homeBranchId },
      { company: true, branch: true },
    );
  }
  const result = await executeWrite(await writeCaller(deps), createCommand(deps, companyId), body);
  return { data: employeeSchema.parse(result.data) };
}

export async function updateEmployee(
  deps: WorkforceWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  const companyId = readCompanyId(body);
  // Read before the write, for the same reason as in createEmployee. Only a
  // changed company or branch has to be active: a record that points at one that
  // was deactivated since can still have its other fields edited.
  const parsed = updateEmployeeBodySchema.safeParse(stripClientScope(body));
  if (parsed.success) {
    await assertCan(deps, EDIT);
    const current = await readEmployeeByCode(deps, code);
    if (!current) {
      throw notFound();
    }
    await assertOrgRefs(
      deps,
      { companyId, homeBranchId: parsed.data.homeBranchId },
      {
        company: companyId !== current.companyId,
        branch: parsed.data.homeBranchId !== current.homeBranchId,
      },
    );
  }
  const result = await executeWrite(
    await writeCaller(deps),
    updateCommand(deps, code, companyId),
    body,
  );
  return { data: employeeSchema.parse(result.data) };
}

/** Make inactive or make active. The reason is mandatory. Writes the outbox row too. */
export async function setEmployeeStatus(
  deps: WorkforceWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: EmployeeData }> {
  const result = await executeWrite(await writeCaller(deps), statusCommand(deps, code), body);
  return { data: employeeSchema.parse(result.data) };
}

/**
 * Both ids are checked here, not by a foreign key (see the migration). A
 * company or branch the caller cannot see reads as missing.
 */
export async function assertOrgRefs(
  caller: WorkforceCaller,
  refs: { companyId: string; homeBranchId: string },
  check: { company: boolean; branch: boolean },
): Promise<void> {
  const org = orgCaller(caller);
  const company = await visible(() => readCompany(org, refs.companyId));
  if (!company) {
    throw invalidField('companyId', 'Choose a company.');
  }
  const branch = await visible(() => readBranch(org, refs.homeBranchId));
  if (!branch) {
    throw invalidField('homeBranchId', 'Choose a home branch.');
  }
  if (branch.companyId !== company.id) {
    throw invalidField('homeBranchId', employeeBranchOutsideCompany);
  }
  if (check.company && !company.active) {
    throw invalidField('companyId', employeeCompanyInactive);
  }
  if (check.branch && !branch.active) {
    throw invalidField('homeBranchId', employeeBranchInactive);
  }
}

async function visible<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ScopedRecordNotFoundError) {
      return null;
    }
    throw error;
  }
}

/** The pipeline strips `companyId` from the body, so the route reads it first, as org does for a branch. */
function readCompanyId(body: unknown): string {
  const company =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>).companyId : null;
  if (typeof company !== 'string' || !UUID.test(company)) {
    throw invalidField('companyId', employeeCompanyRequired);
  }
  return company;
}

function alreadyExists(): WriteError {
  return invalidField('code', employeeAlreadyExists);
}

function createCommand(
  deps: WorkforceWriteDeps,
  companyId: string,
): WriteCommand<CreateEmployeeBody, EmployeeView> {
  return {
    module: 'workforce',
    entity: 'employee',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createEmployeeBodySchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const input = session.input;
      if (await findEmployeeByCode(session.tx, input.code)) {
        throw alreadyExists();
      }
      try {
        const row = await insertEmployee(session.tx, {
          id: uuidv7(),
          code: input.code,
          fullName: input.fullName.trim(),
          designation: input.designation.trim(),
          dateOfJoining: input.dateOfJoining,
          workEmail: input.workEmail,
          mobile: input.mobile,
          companyId,
          homeBranchId: input.homeBranchId,
          source: ownEmploymentSource,
          externalRef: null,
          stamp: session.stamp,
        });
        return viewOf(row, null, null, await policyOf(deps, session.tx), {
          createdByLabel: session.actor.label,
          updatedByLabel: session.actor.label,
        });
      } catch (error) {
        if (isConstraintViolation(error, CODE_CONSTRAINT)) {
          throw alreadyExists();
        }
        throw error;
      }
    },
    auditedRows: (_session, record) => [employeeRow(null, record, 'insert')],
    toData,
    branchId: (record) => record.homeBranchId,
  };
}

function updateCommand(
  deps: WorkforceWriteDeps,
  code: string,
  companyId: string,
): WriteCommand<UpdateEmployeeBody, EmployeeView> {
  return {
    module: 'workforce',
    entity: 'employee',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateEmployeeBodySchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadVisible(deps, tx, code),
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      const input = session.input;
      const row = await updateEmployeeProfile(
        session.tx,
        existing,
        {
          fullName: input.fullName.trim(),
          designation: input.designation.trim(),
          dateOfJoining: input.dateOfJoining,
          workEmail: input.workEmail,
          mobile: input.mobile,
          companyId,
          homeBranchId: input.homeBranchId,
        },
        session.stamp,
      );
      if (row === 'conflict') {
        return 'conflict';
      }
      return viewOf(row, existing.separation, existing.accessRequest, existing.exitPolicy, {
        createdByLabel: existing.createdByLabel,
        updatedByLabel: session.actor.label,
        approvedByLabel: existing.approvedByLabel,
        requestedByLabel: existing.requestedByLabel,
      });
    },
    auditedRows: (session, record) => [employeeRow(session.existing, record, 'update')],
    toData,
    branchId: (record) => record.homeBranchId,
  };
}

function statusCommand(
  deps: WorkforceWriteDeps,
  code: string,
): WriteCommand<SetEmployeeStatusInput, StatusRecord> {
  return {
    module: 'workforce',
    entity: 'employee',
    permission: { kind: 'catalogue', key: STATUS },
    schema: setEmployeeStatusSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadVisible(deps, tx, code),
    write: async (session) => {
      const existing = session.existing;
      if (!existing) {
        return 'conflict';
      }
      enforce(() => assertStatusChange(existing.status, session.input.status));
      const { employee, event, superseded } = await changeStatus(
        session.tx,
        existing,
        {
          status: session.input.status,
          reason: session.input.reason.trim(),
          effectiveOn: session.input.effectiveOn,
          trigger: 'admin',
        },
        session.stamp,
      );
      return {
        ...viewOf(employee, superseded ? null : existing.separation, existing.accessRequest, existing.exitPolicy, {
          createdByLabel: existing.createdByLabel,
          updatedByLabel: session.actor.label,
          approvedByLabel: existing.approvedByLabel,
          requestedByLabel: existing.requestedByLabel,
        }),
        event,
        superseded,
      };
    },
    auditedRows: (session, record) => [
      employeeRow(session.existing, record, 'update'),
      ...(record.event ? [eventRow(record.event, record.homeBranchId)] : []),
      ...(record.superseded
        ? [
            separationRow(
              record.superseded.before,
              record.superseded.after,
              record.homeBranchId,
              'update',
            ),
          ]
        : []),
    ],
    toData,
    branchId: (record) => record.homeBranchId,
  };
}

/** The employee as the caller may see it, with the records shown beside it. */
export async function loadVisible(
  deps: WorkforceCaller,
  tx: AppDatabase,
  code: string,
): Promise<EmployeeView | null> {
  const record = await findVisibleEmployeeByCode(tx, code);
  if (!record) {
    return null;
  }
  return loadView(tx, record, await policyOf(deps, tx));
}
