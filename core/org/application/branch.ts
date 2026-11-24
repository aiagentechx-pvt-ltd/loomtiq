import { listRecordHistory } from '@loomtiq/audit';
import { assertPermission, AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  executeWrite,
  isUniqueViolation,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type WriteCaller,
  type WriteCommand,
} from '@loomtiq/write';
import {
  createBranchBodySchema,
  branchAlreadyExists,
  branchLegalCompany,
  branchListQuerySchema,
  branchSchema,
  branchCompanyOptionsSchema,
  branchCompanyRequired,
  branchSelectCompany,
  setBranchActiveSchema,
  nextFreeNumericCode,
  unitCodeTaken,
  unitParentRequired,
  updateBranchSchema,
  type CreateBranchBody,
  type BranchData,
  type BranchListData,
  type BranchCompanyOptions,
  type SetBranchActiveInput,
  type UpdateBranchInput,
} from '@loomtiq/contracts';
import { branchEdit, branchSave } from '../domain/permissions';
import {
  findBranchByCode,
  findCompany,
  findVisibleBranchByCode,
  findVisibleCompany,
  includeCreatedBranch,
  insertBranch,
  listVisibleBranches,
  listVisibleCompanyOptions,
  updateBranchActive,
  updateBranchDetails,
  type BranchRecord,
} from '../infra/repository';
import { findUnit, listLevelCodes } from '../infra/unit-repository';
import type { OrgCaller } from './records';
import { unitChangeRow } from './unit-audit';
import { placeBranch, plainDateIn, requireBranchZone, syncUnitActivity } from './unit-sync';
import { moveBranchToCompany, type OrgWriteDeps, type SiteLedger } from './writes';

interface BranchView extends BranchRecord {
  companyCode: string;
  companyName: string;
  createdByLabel: string;
  updatedByLabel: string;
}

const SAVE = permissionKey(branchSave);
const EDIT = permissionKey(branchEdit);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listBranches(caller: OrgCaller, query: unknown): Promise<BranchListData> {
  const parsed = branchListQuerySchema.parse(query);
  const companyId = chosenCompany(caller.auth, parsed.companyId);
  if (caller.auth.assignment.level === 'corporate' && !companyId) {
    throw new WriteError(WriteErrorCode.invalid, branchSelectCompany, {
      fields: [{ field: 'companyId', message: branchSelectCompany }],
    });
  }
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const page = await listVisibleBranches(tx, {
      active: parsed.status === 'active',
      search: parsed.search,
      page: parsed.page,
      pageSize: parsed.pageSize,
      sortField: parsed.sortField,
      sortDirection: parsed.sortDirection,
      companyId,
    });
    const rows = await Promise.all(
      page.rows.map(async (row) =>
        branchSchema.parse(toData(await withLabels(tx, row, row.companyCode, row.companyName))),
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

export async function listBranchCompanyOptions(caller: OrgCaller): Promise<BranchCompanyOptions> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    branchCompanyOptionsSchema.parse({ rows: await listVisibleCompanyOptions(tx) }),
  );
}

export async function readBranchByCode(
  caller: OrgCaller,
  code: string,
): Promise<BranchData | null> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const view = await loadView(tx, code);
    return view ? branchSchema.parse(toData(view)) : null;
  });
}

export async function createBranch(
  deps: OrgWriteDeps,
  body: unknown,
): Promise<{ data: BranchData }> {
  assertCorporate(deps.auth, SAVE);
  const companyId = readCompanyId(body);
  const placement = readPlacement(body);
  const result = await executeWrite(
    await caller(deps),
    createCommand(companyId, placement, deps.sites),
    body,
  );
  return { data: branchSchema.parse(result.data) };
}

export async function updateBranch(
  deps: OrgWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: BranchData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await caller(deps), updateCommand(code), body);
  return { data: branchSchema.parse(result.data) };
}

export async function setBranchStatus(
  deps: OrgWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: BranchData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await caller(deps), statusCommand(code, deps.sites), body);
  return { data: branchSchema.parse(result.data) };
}

/**
 * Screen move. Checks `master-data.branch.edit` and corporate, then reuses
 * `moveBranchToCompany` so the audit row stays the pipeline's `company_id` change.
 */
export async function moveBranch(
  deps: OrgWriteDeps,
  code: string,
  body: unknown,
): Promise<{ data: BranchData }> {
  assertCorporate(deps.auth, EDIT);
  const target = readMoveTarget(body);
  const scope = await deps.resolver.resolve(deps.auth);
  assertPermission({
    catalogue: deps.catalogue,
    granted: deps.granted,
    permission: EDIT,
    auth: deps.auth,
    scope,
  });
  const current = await withScopedTransaction(deps.db, deps.auth, deps.resolver, (tx) =>
    findVisibleBranchByCode(tx, code),
  );
  if (!current) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  await moveBranchToCompany(deps, current.id, target.companyId, { version: target.version });
  const data = await readBranchByCode(reader(deps), code);
  if (!data) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return { data };
}

/**
 * The company a branch list is narrowed to. Branch and unit scope pass none: the list is already
 * limited to the session's branch ids, which for a unit are the branches under it today.
 */
function chosenCompany(
  auth: VerifiedAuthContext,
  queryCompanyId: string | undefined,
): string | undefined {
  const assignment = auth.assignment;
  switch (assignment.level) {
    case 'company':
      return assignment.companyId;
    case 'corporate':
      return queryCompanyId;
    case 'branch':
    case 'unit':
      return undefined;
    default: {
      const unknown: never = assignment;
      throw new AuthError(
        AuthErrorCode.missingPermission,
        `Unknown scope assignment ${JSON.stringify(unknown)}.`,
      );
    }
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

function reader(deps: OrgWriteDeps): OrgCaller {
  return { db: deps.db, auth: deps.auth, resolver: deps.resolver };
}

function createCommand(
  companyId: string,
  placement: Placement,
  sites: SiteLedger | undefined,
): WriteCommand<CreateBranchBody, BranchView> {
  let unitRow: AuditedRow | null = null;
  return {
    module: 'org',
    entity: 'branch',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createBranchBodySchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const owner = await findVisibleCompany(session.tx, companyId);
      if (!owner) {
        throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
      }
      const taken = await findBranchByCode(session.tx, session.input.code);
      if (taken) {
        // From the hierarchy screen the message names the holder and offers the next free code.
        throw placement.parentUnitId
          ? await takenWithSuggestion(session.tx, session.input.code, taken.name)
          : alreadyExists();
      }
      const legal = branchLegalCompany(session.input);
      try {
        const row = await insertBranch(session.tx, {
          id: uuidv7(),
          companyId,
          code: session.input.code,
          name: session.input.name,
          address: session.input.address,
          latitude: session.input.latitude,
          longitude: session.input.longitude,
          timeZone: session.input.timeZone,
          legalCompany: legal,
          stamp: session.stamp,
        });
        await includeCreatedBranch(session.tx, row.id);
        await sites?.reserve(session.tx, row.id, plainDateIn(row.timeZone, session.stamp.at));
        const zone = placement.parentUnitId
          ? await requireBranchZone(
              session.tx,
              placement.parentUnitId,
              companyId,
              placement.activeFrom ?? plainDateIn(row.timeZone, session.stamp.at),
            )
          : null;
        await placeBranch(session.tx, row.id, session.stamp, {
          ...(zone ? { zoneId: zone.id } : {}),
          ...(placement.activeFrom ? { activeFrom: placement.activeFrom } : {}),
        });
        const placed = await findUnit(session.tx, row.id);
        unitRow = unitChangeRow({
          unitId: row.id,
          action: 'insert',
          kind: 'created',
          effectiveOn: placed?.activeFrom ?? plainDateIn(row.timeZone, session.stamp.at),
          parent: zone
            ? { level: 'zone', code: zone.displayCode ?? '', name: zone.displayName ?? '' }
            : null,
        });
        return viewOf(row, owner.code, owner.name, session.actor.label, session.actor.label);
      } catch (error) {
        throw mappedUnique(error);
      }
    },
    auditedRows: (_session, record) => [
      audit(null, record, 'insert'),
      ...(unitRow ? [unitRow] : []),
    ],
    toData,
    branchId: (record) => record.id,
  };
}

function updateCommand(code: string): WriteCommand<UpdateBranchInput, BranchView> {
  return {
    module: 'org',
    entity: 'branch',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateBranchSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => loadView(tx, code),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      try {
        const row = await updateBranchDetails(
          session.tx,
          session.existing,
          {
            name: session.input.name,
            address: session.input.address,
            latitude: session.input.latitude,
            longitude: session.input.longitude,
            timeZone: session.input.timeZone,
            legalCompany: branchLegalCompany(session.input),
          },
          session.stamp,
        );
        if (row === 'conflict') {
          return 'conflict';
        }
        return viewOf(
          row,
          session.existing.companyCode,
          session.existing.companyName,
          session.existing.createdByLabel,
          session.actor.label,
        );
      } catch (error) {
        throw mappedUnique(error);
      }
    },
    auditedRows: (session, record) => [audit(session.existing, record, 'update')],
    toData,
    branchId: (record) => record.id,
  };
}

function statusCommand(
  code: string,
  sites: SiteLedger | undefined,
): WriteCommand<SetBranchActiveInput, BranchView> {
  let effectiveOn = '';
  return {
    module: 'org',
    entity: 'branch',
    permission: { kind: 'catalogue', key: EDIT },
    schema: setBranchActiveSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => loadView(tx, code),
    write: async (session) => {
      if (!session.existing) {
        return 'conflict';
      }
      const row = await updateBranchActive(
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
        { id: row.id, level: 'branch' },
        session.input.active,
        session.stamp,
      );
      // Coming back takes a site again and may be refused; closing gives it back.
      if (session.input.active) {
        await sites?.reserve(session.tx, row.id, effectiveOn);
      } else {
        await sites?.release(session.tx, row.id);
      }
      return viewOf(
        row,
        session.existing.companyCode,
        session.existing.companyName,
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
    branchId: (record) => record.id,
  };
}

async function loadView(tx: AppDatabase, code: string): Promise<BranchView | null> {
  const row = await findVisibleBranchByCode(tx, code);
  if (!row) {
    return null;
  }
  const owner = await findCompany(tx, row.companyId);
  if (!owner) {
    return null;
  }
  return withLabels(tx, row, owner.code, owner.name);
}

function viewOf(
  row: BranchRecord,
  companyCode: string,
  companyName: string,
  createdByLabel: string,
  updatedByLabel: string,
): BranchView {
  return { ...row, companyCode, companyName, createdByLabel, updatedByLabel };
}

async function withLabels(
  tx: AppDatabase,
  row: BranchRecord,
  companyCode: string,
  companyName: string,
): Promise<BranchView> {
  const page = await listRecordHistory(
    tx,
    { module: 'org', entity: 'branch', entityId: row.id, limit: 100 },
    [row.id],
  );
  const named = page.items.filter((item) => item.fieldName === 'code' || item.fieldName === 'name');
  const newest = named[0];
  const oldest = named[named.length - 1];
  return viewOf(
    row,
    companyCode,
    companyName,
    oldest?.actorLabel ?? row.createdBy,
    newest?.actorLabel ?? row.updatedBy,
  );
}

function toData(record: BranchView): BranchData {
  const legal = record.legalCompany;
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    active: record.active,
    companyId: record.companyId,
    companyCode: record.companyCode,
    companyName: record.companyName,
    address: record.address,
    latitude: record.latitude,
    longitude: record.longitude,
    timeZone: record.timeZone,
    registeredName: legal?.registeredName ?? '',
    registrationNo: legal?.registrationNo ?? '',
    taxNo: legal?.taxNo ?? '',
    registeredAddress: legal?.registeredAddress ?? '',
    exportCode: legal?.exportCode ?? null,
    customsCode: legal?.customsCode ?? null,
    legalCompany: legal,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    createdBy: record.createdByLabel,
    updatedAt: record.updatedAt.toISOString(),
    updatedBy: record.updatedByLabel,
  };
}

function audit(
  before: BranchView | null,
  after: BranchView,
  action: 'insert' | 'update',
): AuditedRow {
  return {
    entity: 'branch',
    entityId: after.id,
    action,
    branchId: after.id,
    fields: [
      { field: 'code', before: before?.code, after: after.code },
      { field: 'name', before: before?.name, after: after.name },
      { field: 'active', before: before?.active, after: after.active },
      { field: 'company_id', before: before?.companyId, after: after.companyId },
      { field: 'address', before: before?.address, after: after.address },
      { field: 'latitude', before: before?.latitude ?? null, after: after.latitude },
      { field: 'longitude', before: before?.longitude ?? null, after: after.longitude },
      { field: 'time_zone', before: before?.timeZone ?? null, after: after.timeZone },
      {
        field: 'legal_company',
        before: before?.legalCompany ?? null,
        after: after.legalCompany,
      },
    ],
  };
}

async function takenWithSuggestion(
  tx: AppDatabase,
  code: string,
  holderName: string,
): Promise<WriteError> {
  const used = (await listLevelCodes(tx, 'branch')).map((row) => row.code);
  const message = unitCodeTaken(code, holderName, nextFreeNumericCode(code, used));
  return new WriteError(WriteErrorCode.invalid, message, { fields: [{ field: 'code', message }] });
}

function alreadyExists(): WriteError {
  return new WriteError(WriteErrorCode.invalid, branchAlreadyExists, {
    fields: [{ field: 'code', message: branchAlreadyExists }],
  });
}

function mappedUnique(error: unknown): unknown {
  if (!isUniqueViolation(error)) {
    return error;
  }
  const constraint = constraintOf(error);
  if (constraint === 'branch_tenant_code_lower_uidx' || constraint === 'branch_tenant_code_uidx') {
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
      const match = /"(branch_[a-z0-9_]+)"/.exec(record.message);
      if (match?.[1]) {
        return match[1];
      }
    }
    current = current instanceof Error ? current.cause : record.cause;
  }
  return undefined;
}

interface Placement {
  parentUnitId: string | null;
  activeFrom: string | null;
}

/**
 * Where a new branch goes in the tree. Both are command arguments, read before executeWrite like
 * the company id. Without a zone the branch goes under its company's hidden default path.
 */
function readPlacement(body: unknown): Placement {
  const record = recordOf(body);
  const parent = record.parentUnitId;
  const from = record.activeFrom;
  if (
    parent !== undefined &&
    parent !== null &&
    (typeof parent !== 'string' || !UUID.test(parent))
  ) {
    throw new WriteError(WriteErrorCode.invalid, unitParentRequired, {
      fields: [{ field: 'parentUnitId', message: unitParentRequired }],
    });
  }
  if (
    from !== undefined &&
    from !== null &&
    (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from))
  ) {
    throw new WriteError(WriteErrorCode.invalid, 'Enter a date.', {
      fields: [{ field: 'activeFrom', message: 'Enter a date.' }],
    });
  }
  return {
    parentUnitId: typeof parent === 'string' ? parent : null,
    activeFrom: typeof from === 'string' ? from : null,
  };
}

function readCompanyId(body: unknown): string {
  const record = recordOf(body);
  const company = record.companyId;
  if (typeof company !== 'string' || !UUID.test(company)) {
    throw new WriteError(WriteErrorCode.invalid, branchCompanyRequired, {
      fields: [{ field: 'companyId', message: branchCompanyRequired }],
    });
  }
  return company;
}

function readMoveTarget(body: unknown): { version: number; companyId: string } {
  const record = recordOf(body);
  const company = record.companyId;
  const version = record.version;
  if (typeof company !== 'string' || !UUID.test(company)) {
    throw new WriteError(WriteErrorCode.invalid, branchCompanyRequired, {
      fields: [{ field: 'companyId', message: branchCompanyRequired }],
    });
  }
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new WriteError(WriteErrorCode.invalid, 'Version must be a whole number.', {
      fields: [{ field: 'version', message: 'Version must be a whole number.' }],
    });
  }
  return { version, companyId: company };
}

function recordOf(body: unknown): Record<string, unknown> {
  if (typeof body === 'object' && body !== null) {
    return body as Record<string, unknown>;
  }
  return {};
}
