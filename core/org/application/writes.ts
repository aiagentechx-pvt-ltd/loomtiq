import type { AuditActor, AuditValue } from '@loomtiq/audit';
import type { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  executeWrite,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type WriteCaller,
  type WriteCommand,
} from '@loomtiq/write';
import {
  createBranchSettingSchema,
  createCompanySettingSchema,
  branchMasterSchema,
  branchMoveSameCompany,
  moveBranchSchema,
  orgMasterSchema,
  setBranchTimeZoneSchema,
  orgSettingSchema,
  updateBranchSettingSchema,
  updateLegalCompanySchema,
  updateCompanySettingSchema,
  type CreateBranchSettingInput,
  type CreateCompanySettingInput,
  type BranchMaster,
  type LegalCompany,
  type MoveBranchInput,
  type OrgMaster,
  type SetBranchTimeZoneInput,
  type OrgSettingData,
  type UpdateBranchSettingInput,
  type UpdateLegalCompanyInput,
  type UpdateCompanySettingInput,
} from '@loomtiq/contracts';
import {
  findBranchSetting,
  findCompanySetting,
  findVisibleBranch,
  findVisibleCompany,
  insertBranchSetting,
  insertCompanySetting,
  updateBranchLegalCompany,
  updateBranchCompany,
  updateBranchTimeZone,
  updateBranchSetting as updateBranchSettingRow,
  updateCompanyLegalCompany,
  updateCompanySetting as updateCompanySettingRow,
  type BranchRecord,
  type OwnedSettingRecord,
  type CompanyRecord,
} from '../infra/repository';
import { unitChangeRow } from './unit-audit';
import { relinkBranchToCompany } from './unit-sync';

/**
 * Plan units for branches (ADR-0019: a site is every active branch). The api host wires it to the
 * plan ledger, so this module never imports `@loomtiq/entitlements`. Both calls run on the write's
 * own transaction, so the unit commits or rolls back with the branch change. `reserve` refuses a
 * full or inactive plan with the ledger's own error; `today` is the branch's business date.
 */
export interface SiteLedger {
  reserve(tx: AppDatabase, branchId: string, today: string): Promise<void>;
  release(tx: AppDatabase, branchId: string): Promise<void>;
}

/** Caller for an org command. There is no HTTP route until the screen permission keys exist. */
export interface OrgWriteDeps {
  /** Without it a branch change takes no plan unit. The api host always passes it. */
  readonly sites?: SiteLedger;
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly auth: VerifiedAuthContext;
  readonly granted: ReadonlySet<string>;
  readonly actor: AuditActor;
}

export async function updateLegalCompany(
  deps: OrgWriteDeps,
  body: unknown,
): Promise<{ data: OrgMaster }> {
  const result = await executeWrite(await caller(deps), legalCompanyCommand(legalKind(body)), body);
  return { data: orgMasterSchema.parse(result.data) };
}

/**
 * Point the branch at another company. Branch-owned rows keep their branch id
 * and are not rewritten. The next resolve follows the new `org.branch.company_id`.
 */
export async function moveBranchToCompany(
  deps: OrgWriteDeps,
  branchId: string,
  companyId: string,
  body: unknown,
): Promise<{ data: BranchMaster }> {
  const result = await executeWrite(await caller(deps), moveCommand(branchId, companyId), body);
  return { data: branchMasterSchema.parse(result.data) };
}

/**
 * Store the branch IANA zone. The branch id is an argument because
 * executeWrite strips organisation ids from the body. There is no HTTP route.
 * This command does not resolve the work date.
 */
export async function setBranchTimeZone(
  deps: OrgWriteDeps,
  branchId: string,
  body: unknown,
): Promise<{ data: BranchMaster }> {
  const result = await executeWrite(await caller(deps), timeZoneCommand(branchId), body);
  return { data: branchMasterSchema.parse(result.data) };
}

export async function createBranchSetting(
  deps: OrgWriteDeps,
  branchId: string,
  body: unknown,
): Promise<{ data: OrgSettingData }> {
  const result = await executeWrite(await caller(deps), branchSettingCreate(branchId), body);
  return { data: orgSettingSchema.parse(result.data) };
}

export async function updateBranchSetting(
  deps: OrgWriteDeps,
  body: unknown,
): Promise<{ data: OrgSettingData }> {
  const result = await executeWrite(await caller(deps), branchSettingUpdate(), body);
  return { data: orgSettingSchema.parse(result.data) };
}

export async function createCompanySetting(
  deps: OrgWriteDeps,
  companyId: string,
  body: unknown,
): Promise<{ data: OrgSettingData }> {
  const result = await executeWrite(await caller(deps), companySettingCreate(companyId), body);
  return { data: orgSettingSchema.parse(result.data) };
}

export async function updateCompanySetting(
  deps: OrgWriteDeps,
  body: unknown,
): Promise<{ data: OrgSettingData }> {
  const result = await executeWrite(await caller(deps), companySettingUpdate(), body);
  return { data: orgSettingSchema.parse(result.data) };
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

function legalKind(body: unknown): 'company' | 'branch' {
  if (typeof body === 'object' && body !== null && 'kind' in body && body.kind === 'company') {
    return 'company';
  }
  return 'branch';
}

function legalCompanyCommand(
  kind: 'company' | 'branch',
): WriteCommand<UpdateLegalCompanyInput, OrgMasterRecord> {
  return {
    module: 'org',
    entity: kind,
    permission: { kind: 'authenticated' },
    schema: updateLegalCompanySchema,
    expectedVersion: (input) => input.version,
    load: async (tx, input) => {
      if (input.kind !== kind) {
        return null;
      }
      if (kind === 'company') {
        const row = await findVisibleCompany(tx, input.id);
        return row ? fromCompany(row) : null;
      }
      const row = await findVisibleBranch(tx, input.id);
      return row ? fromBranch(row) : null;
    },
    write: async (session) => {
      if (!session.existing || session.existing.kind !== session.input.kind) {
        return 'conflict';
      }
      if (session.input.kind === 'company') {
        const written = await updateCompanyLegalCompany(
          session.tx,
          session.existing,
          session.input.legalCompany,
          session.stamp,
        );
        return written === 'conflict' ? 'conflict' : fromCompany(written);
      }
      const written = await updateBranchLegalCompany(
        session.tx,
        session.existing,
        session.input.legalCompany,
        session.stamp,
      );
      return written === 'conflict' ? 'conflict' : fromBranch(written);
    },
    auditedRows: (session, record) => [
      {
        entity: record.kind,
        entityId: record.id,
        action: 'update',
        branchId: record.kind === 'branch' ? record.id : null,
        fields: [
          {
            field: 'legal_company',
            before: legalAudit(session.existing?.legalCompany ?? null),
            after: legalAudit(record.legalCompany),
          },
        ],
      },
    ],
    toData: toMaster,
    branchId: (record) => (record.kind === 'branch' ? record.id : null),
  };
}

function moveCommand(
  branchId: string,
  companyId: string,
): WriteCommand<MoveBranchInput, OrgMasterRecord> {
  let effectiveOn = '';
  return {
    module: 'org',
    entity: 'branch',
    permission: { kind: 'authenticated' },
    schema: moveBranchSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      const row = await findVisibleBranch(tx, branchId);
      return row ? fromBranch(row) : null;
    },
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      if (session.existing.companyId === companyId) {
        throw new WriteError(WriteErrorCode.invalid, branchMoveSameCompany, {
          fields: [{ field: 'companyId', message: branchMoveSameCompany }],
        });
      }
      const target = await findVisibleCompany(session.tx, companyId);
      if (!target) {
        throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
      }
      const written = await updateBranchCompany(
        session.tx,
        session.existing,
        companyId,
        session.stamp,
      );
      if (written === 'conflict') {
        return 'conflict';
      }
      effectiveOn = await relinkBranchToCompany(session.tx, written.id, companyId, session.stamp);
      return fromBranch(written);
    },
    auditedRows: (session, record) => [
      {
        entity: 'branch',
        entityId: record.id,
        action: 'update',
        branchId: record.id,
        fields: [
          {
            field: 'company_id',
            before: session.existing?.companyId ?? null,
            after: record.companyId,
          },
        ],
      },
      unitChangeRow({
        unitId: record.id,
        action: 'update',
        kind: 'company_moved',
        effectiveOn,
      }),
    ],
    toData: toMaster,
    branchId: (record) => record.id,
  };
}

function timeZoneCommand(branchId: string): WriteCommand<SetBranchTimeZoneInput, OrgMasterRecord> {
  return {
    module: 'org',
    entity: 'branch',
    permission: { kind: 'authenticated' },
    schema: setBranchTimeZoneSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      const row = await findVisibleBranch(tx, branchId);
      return row ? fromBranch(row) : null;
    },
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      const written = await updateBranchTimeZone(
        session.tx,
        session.existing,
        session.input.timeZone,
        session.stamp,
      );
      return written === 'conflict' ? 'conflict' : fromBranch(written);
    },
    auditedRows: (session, record) => [
      {
        entity: 'branch',
        entityId: record.id,
        action: 'update',
        branchId: record.id,
        fields: [
          {
            field: 'time_zone',
            before: session.existing?.timeZone ?? null,
            after: record.timeZone,
          },
        ],
      },
    ],
    toData: toMaster,
    branchId: (record) => record.id,
  };
}

function branchSettingCreate(
  branchId: string,
): WriteCommand<CreateBranchSettingInput, OwnedSettingRecord> {
  return {
    module: 'org',
    entity: 'branch_setting',
    permission: { kind: 'authenticated' },
    schema: createBranchSettingSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    rules: (input, scope) => {
      assertOwner(scope.branchIds, branchId);
      return { input, overwritten: [] };
    },
    write: (session) =>
      insertBranchSetting(session.tx, {
        id: uuidv7(),
        branchId,
        code: session.input.code,
        name: session.input.name,
        stamp: session.stamp,
      }),
    auditedRows: (_session, record) => [settingAudit(null, record, 'insert', record.ownerId)],
    toData: toSetting,
    branchId: (record) => record.ownerId,
    uniqueField: { field: 'code', message: 'Code is already in use.' },
  };
}

function branchSettingUpdate(): WriteCommand<UpdateBranchSettingInput, OwnedSettingRecord> {
  return {
    module: 'org',
    entity: 'branch_setting',
    permission: { kind: 'authenticated' },
    schema: updateBranchSettingSchema,
    expectedVersion: (input) => input.version,
    load: (tx, input) => findBranchSetting(tx, input.id),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      return updateBranchSettingRow(session.tx, session.existing, session.input, session.stamp);
    },
    auditedRows: (session, record) => [
      settingAudit(session.existing, record, 'update', record.ownerId),
    ],
    toData: toSetting,
    branchId: (record) => record.ownerId,
    uniqueField: { field: 'code', message: 'Code is already in use.' },
  };
}

function companySettingCreate(
  companyId: string,
): WriteCommand<CreateCompanySettingInput, OwnedSettingRecord> {
  return {
    module: 'org',
    entity: 'company_setting',
    permission: { kind: 'authenticated' },
    schema: createCompanySettingSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    rules: (input, scope) => {
      assertOwner(scope.companyIds, companyId);
      return { input, overwritten: [] };
    },
    write: (session) =>
      insertCompanySetting(session.tx, {
        id: uuidv7(),
        companyId,
        code: session.input.code,
        name: session.input.name,
        stamp: session.stamp,
      }),
    auditedRows: (_session, record) => [settingAudit(null, record, 'insert', null)],
    toData: toSetting,
    uniqueField: { field: 'code', message: 'Code is already in use.' },
  };
}

function companySettingUpdate(): WriteCommand<UpdateCompanySettingInput, OwnedSettingRecord> {
  return {
    module: 'org',
    entity: 'company_setting',
    permission: { kind: 'authenticated' },
    schema: updateCompanySettingSchema,
    expectedVersion: (input) => input.version,
    load: (tx, input) => findCompanySetting(tx, input.id),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      return updateCompanySettingRow(session.tx, session.existing, session.input, session.stamp);
    },
    auditedRows: (session, record) => [settingAudit(session.existing, record, 'update', null)],
    toData: toSetting,
    uniqueField: { field: 'code', message: 'Code is already in use.' },
  };
}

interface OrgMasterRecord {
  readonly kind: 'company' | 'branch';
  readonly id: string;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedBy: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly companyId: string | null;
  readonly timeZone: string | null;
  readonly legalCompany: LegalCompany | null;
}

function fromCompany(row: CompanyRecord): OrgMasterRecord {
  return {
    kind: 'company',
    id: row.id,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
    code: row.code,
    name: row.name,
    active: row.active,
    companyId: null,
    timeZone: null,
    legalCompany: row.legalCompany,
  };
}

function fromBranch(row: BranchRecord): OrgMasterRecord {
  return {
    kind: 'branch',
    id: row.id,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
    code: row.code,
    name: row.name,
    active: row.active,
    companyId: row.companyId,
    timeZone: row.timeZone,
    legalCompany: row.legalCompany,
  };
}

function toMaster(record: OrgMasterRecord): OrgMaster {
  const shared = {
    id: record.id,
    code: record.code,
    name: record.name,
    active: record.active,
    legalCompany: record.legalCompany,
    version: record.version,
    updatedAt: record.updatedAt.toISOString(),
  };
  if (record.kind === 'company') {
    return { kind: 'company', ...shared };
  }
  if (record.companyId === null) {
    throw new Error('A branch master is missing its company.');
  }
  return { kind: 'branch', companyId: record.companyId, timeZone: record.timeZone, ...shared };
}

function toSetting(record: OwnedSettingRecord): OrgSettingData {
  return {
    id: record.id,
    ownerId: record.ownerId,
    code: record.code,
    name: record.name,
    active: record.active,
    version: record.version,
    updatedAt: record.updatedAt.toISOString(),
  };
}

function settingAudit(
  before: OwnedSettingRecord | null,
  after: OwnedSettingRecord,
  action: 'insert' | 'update',
  branchId: string | null,
): AuditedRow {
  return {
    entity: branchId === null ? 'company_setting' : 'branch_setting',
    entityId: after.id,
    action,
    branchId,
    fields: [
      { field: 'code', before: before?.code, after: after.code },
      { field: 'name', before: before?.name, after: after.name },
      { field: 'active', before: before?.active, after: after.active },
    ],
  };
}

function legalAudit(value: LegalCompany | null): AuditValue {
  if (value === null) {
    return null;
  }
  return {
    registeredName: value.registeredName,
    registrationNo: value.registrationNo,
    taxNo: value.taxNo,
    registeredAddress: value.registeredAddress,
    exportCode: value.exportCode,
    customsCode: value.customsCode,
  };
}

function assertOwner(ids: readonly string[], ownerId: string): void {
  if (!ids.includes(ownerId)) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
}
