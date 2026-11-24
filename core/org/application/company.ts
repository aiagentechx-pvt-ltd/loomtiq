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
  createCompanySchema,
  companyAlreadyExists,
  companyDeactivateBlocked,
  companyLegalCompany,
  companyListQuerySchema,
  companySchema,
  companyWhereUsedSchema,
  setCompanyActiveSchema,
  updateCompanySchema,
  type CreateCompanyInput,
  type CompanyData,
  type CompanyListData,
  type CompanyWhereUsedData,
  type SetCompanyActiveInput,
  type UpdateCompanyInput,
} from '@loomtiq/contracts';
import { companyEdit, companySave, companyView } from '../domain/permissions';
import {
  findCompanyByCode,
  findVisibleCompanyByCode,
  insertCompany,
  listActiveBranchesForCompany,
  listVisibleCompanies,
  updateCompanyActive,
  updateCompanyDetails,
  type CompanyRecord,
} from '../infra/repository';
import type { OrgCaller } from './records';
import { unitChangeRow } from './unit-audit';
import { ensureCompanyUnit, syncUnitActivity } from './unit-sync';
import type { OrgWriteDeps } from './writes';

interface CompanyView extends CompanyRecord {
  activeBranchCount: number;
  activeWarehouseCount: number;
  createdByLabel: string;
  updatedByLabel: string;
}

const VIEW = permissionKey(companyView);
const SAVE = permissionKey(companySave);
const EDIT = permissionKey(companyEdit);

export async function listCompanies(caller: OrgCaller, query: unknown): Promise<CompanyListData> {
  assertCanView(caller.auth);
  const parsed = companyListQuerySchema.parse(query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const page = await listVisibleCompanies(tx, {
      active: parsed.status === 'active',
      search: parsed.search,
      page: parsed.page,
      pageSize: parsed.pageSize,
      sortField: parsed.sortField,
      sortDirection: parsed.sortDirection,
    });
    const rows = await Promise.all(
      page.rows.map(async (row) =>
        companySchema.parse(toData(await withLabels(tx, row, row.activeBranchCount))),
      ),
    );
    return {
      rows,
      total: page.total,
      activeCount: page.activeCount,
      inactiveCount: page.inactiveCount,
    };
  });
}

export async function readCompanyByCode(
  caller: OrgCaller,
  code: string,
): Promise<CompanyData | null> {
  assertCanView(caller.auth);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const row = await findVisibleCompanyByCode(tx, code);
    if (!row) {
      return null;
    }
    const branches = await listActiveBranchesForCompany(tx, row.id);
    return companySchema.parse(toData(await withLabels(tx, row, branches.length)));
  });
}

export async function readCompanyWhereUsed(
  caller: OrgCaller,
  code: string,
): Promise<CompanyWhereUsedData | null> {
  assertCanView(caller.auth);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const row = await findVisibleCompanyByCode(tx, code);
    if (!row) {
      return null;
    }
    const branches = await listActiveBranchesForCompany(tx, row.id);
    return companyWhereUsedSchema.parse({
      items: branches.map((branch) => ({
        key: `${row.id}:${branch.id}`,
        kind: 'branch' as const,
        code: branch.code,
        name: branch.name,
      })),
      blocked: branches.length > 0,
    });
  });
}

export async function createCompany(
  deps: OrgWriteDeps,
  body: unknown,
): Promise<{ data: CompanyData }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await caller(deps), createCommand(), body);
  return { data: companySchema.parse(result.data) };
}

export async function updateCompany(
  deps: OrgWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: CompanyData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await caller(deps), updateCommand(code), body);
  return { data: companySchema.parse(result.data) };
}

export async function setCompanyStatus(
  deps: OrgWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: CompanyData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await caller(deps), statusCommand(code), body);
  return { data: companySchema.parse(result.data) };
}

/** Only corporate and company scope see companies. Any other level, today or added later, is refused. */
function assertCanView(auth: VerifiedAuthContext): void {
  const level = auth.assignment.level;
  if (level !== 'corporate' && level !== 'company') {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${VIEW}.`);
  }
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

function createCommand(): WriteCommand<CreateCompanyInput, CompanyView> {
  let unitRow: AuditedRow | null = null;
  return {
    module: 'org',
    entity: 'company',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createCompanySchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const taken = await findCompanyByCode(session.tx, session.input.code);
      if (taken) {
        throw alreadyExists();
      }
      try {
        const row = await insertCompany(session.tx, {
          id: uuidv7(),
          code: session.input.code,
          name: session.input.name,
          legalCompany: companyLegalCompany(session.input),
          stamp: session.stamp,
        });
        const unit = await ensureCompanyUnit(session.tx, row.id, session.stamp);
        unitRow = unitChangeRow({
          unitId: row.id,
          action: 'insert',
          kind: 'created',
          effectiveOn: unit.activeFrom,
          parent: null,
        });
        return viewOf(row, 0, session.actor.label, session.actor.label);
      } catch (error) {
        throw mappedUnique(error);
      }
    },
    auditedRows: (_session, record) => [
      audit(null, record, 'insert'),
      ...(unitRow ? [unitRow] : []),
    ],
    toData,
  };
}

function updateCommand(code: string): WriteCommand<UpdateCompanyInput, CompanyView> {
  return {
    module: 'org',
    entity: 'company',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateCompanySchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => loadView(tx, code),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      try {
        const row = await updateCompanyDetails(
          session.tx,
          session.existing,
          { name: session.input.name, legalCompany: companyLegalCompany(session.input) },
          session.stamp,
        );
        if (row === 'conflict') {
          return 'conflict';
        }
        return viewOf(
          row,
          session.existing.activeBranchCount,
          session.existing.createdByLabel,
          session.actor.label,
        );
      } catch (error) {
        throw mappedUnique(error);
      }
    },
    auditedRows: (session, record) => [audit(session.existing, record, 'update')],
    toData,
  };
}

function statusCommand(code: string): WriteCommand<SetCompanyActiveInput, CompanyView> {
  let effectiveOn = '';
  return {
    module: 'org',
    entity: 'company',
    permission: { kind: 'catalogue', key: EDIT },
    schema: setCompanyActiveSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => loadView(tx, code),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      if (!session.input.active) {
        const branches = await listActiveBranchesForCompany(session.tx, session.existing.id);
        if (branches.length > 0) {
          throw new WriteError(
            WriteErrorCode.invalid,
            companyDeactivateBlocked(session.existing.name),
          );
        }
      }
      const row = await updateCompanyActive(
        session.tx,
        session.existing,
        session.input.active,
        session.stamp,
      );
      if (row === 'conflict') {
        return 'conflict';
      }
      effectiveOn = await syncUnitActivity(
        session.tx,
        { id: row.id, level: 'company' },
        session.input.active,
        session.stamp,
      );
      return viewOf(
        row,
        session.existing.activeBranchCount,
        session.existing.createdByLabel,
        session.actor.label,
      );
    },
    auditedRows: (session, record) => [
      audit(session.existing, record, 'update'),
      unitChangeRow({
        unitId: record.id,
        action: 'update',
        kind: session.input.active ? 'active' : 'inactive',
        effectiveOn,
      }),
    ],
    toData,
  };
}

async function loadView(tx: AppDatabase, code: string): Promise<CompanyView | null> {
  const row = await findVisibleCompanyByCode(tx, code);
  if (!row) {
    return null;
  }
  const branches = await listActiveBranchesForCompany(tx, row.id);
  return withLabels(tx, row, branches.length);
}

function viewOf(
  row: CompanyRecord,
  activeBranchCount: number,
  createdByLabel: string,
  updatedByLabel: string,
): CompanyView {
  return {
    ...row,
    activeBranchCount,
    activeWarehouseCount: 0,
    createdByLabel,
    updatedByLabel,
  };
}

async function withLabels(
  tx: AppDatabase,
  row: CompanyRecord,
  activeBranchCount: number,
): Promise<CompanyView> {
  const page = await listRecordHistory(
    tx,
    { module: 'org', entity: 'company', entityId: row.id, limit: 100 },
    [],
  );
  const named = page.items.filter((item) => item.fieldName === 'code' || item.fieldName === 'name');
  const newest = named[0];
  const oldest = named[named.length - 1];
  return viewOf(
    row,
    activeBranchCount,
    oldest?.actorLabel ?? row.createdBy,
    newest?.actorLabel ?? row.updatedBy,
  );
}

function toData(record: CompanyView): CompanyData {
  const legal = record.legalCompany;
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    active: record.active,
    registeredName: legal?.registeredName ?? '',
    registrationNo: legal?.registrationNo ?? '',
    taxNo: legal?.taxNo ?? '',
    registeredAddress: legal?.registeredAddress ?? '',
    legalCompany: legal,
    activeBranchCount: record.activeBranchCount,
    activeWarehouseCount: record.activeWarehouseCount,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    createdBy: record.createdByLabel,
    updatedAt: record.updatedAt.toISOString(),
    updatedBy: record.updatedByLabel,
  };
}

function audit(
  before: CompanyView | null,
  after: CompanyView,
  action: 'insert' | 'update',
): AuditedRow {
  return {
    entity: 'company',
    entityId: after.id,
    action,
    branchId: null,
    fields: [
      { field: 'code', before: before?.code, after: after.code },
      { field: 'name', before: before?.name, after: after.name },
      { field: 'active', before: before?.active, after: after.active },
      {
        field: 'legal_company',
        before: before?.legalCompany ?? null,
        after: after.legalCompany,
      },
    ],
  };
}

function alreadyExists(): WriteError {
  return new WriteError(WriteErrorCode.invalid, companyAlreadyExists, {
    fields: [{ field: 'code', message: companyAlreadyExists }],
  });
}

function mappedUnique(error: unknown): unknown {
  if (!isUniqueViolation(error)) {
    return error;
  }
  const constraint = constraintOf(error);
  if (
    constraint === 'company_tenant_code_lower_uidx' ||
    constraint === 'company_tenant_code_uidx'
  ) {
    return alreadyExists();
  }
  return error;
}

function constraintOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const record = current as { constraint?: unknown; message?: unknown; cause?: unknown };
    if (typeof record.constraint === 'string') {
      return record.constraint;
    }
    if (typeof record.message === 'string') {
      const match = /"(company_[a-z_]+)"/.exec(record.message);
      if (match?.[1]) {
        return match[1];
      }
    }
    current = current instanceof Error ? current.cause : record.cause;
  }
  return undefined;
}
