import { and, asc, count, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { readSessionSetting, type AppDatabase } from '@loomtiq/db';
import { legalCompanySchema, type LegalCompany } from '@loomtiq/contracts';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { branch, branchSetting, organisation, company, companySetting } from './schema';
import { setSessionBranchIds } from './session.sql-escape';

export interface CompanyRecord {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  active: boolean;
  legalCompany: LegalCompany | null;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface CompanyListQuery {
  active: boolean;
  search: string;
  page: number;
  pageSize: number;
  sortField: 'code' | 'name' | 'registeredName' | 'activeBranches' | 'activeWarehouses';
  sortDirection: 'asc' | 'desc';
}

export interface CompanyListResult {
  rows: readonly (CompanyRecord & { activeBranchCount: number })[];
  total: number;
  activeCount: number;
  inactiveCount: number;
}

export interface BranchRecord {
  id: string;
  tenantId: string;
  companyId: string;
  code: string;
  name: string;
  active: boolean;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  /** IANA zone, or null until one is set. */
  timeZone: string | null;
  legalCompany: LegalCompany | null;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface BranchListQuery {
  active: boolean;
  search: string;
  page: number;
  pageSize: number;
  sortField: 'code' | 'name' | 'company' | 'timeZone' | 'registeredName';
  sortDirection: 'asc' | 'desc';
  companyId?: string;
}

export interface BranchListRow extends BranchRecord {
  companyCode: string;
  companyName: string;
}

export interface BranchListResult {
  rows: readonly BranchListRow[];
  total: number;
  activeCount: number;
  inactiveCount: number;
}

export interface OwnedSettingRecord {
  id: string;
  tenantId: string;
  ownerId: string;
  code: string;
  name: string;
  active: boolean;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

/** The tenant's companies and branches for the scope resolver. A unit assignment needs each branch's time zone. */
export async function listScopeRows(tx: AppDatabase): Promise<{
  companies: { id: string }[];
  branches: { id: string; companyId: string; timeZone: string | null }[];
}> {
  const companies = await tx.select({ id: company.id }).from(company);
  const branches = await tx
    .select({ id: branch.id, companyId: branch.companyId, timeZone: branch.timeZone })
    .from(branch);
  return { companies, branches };
}

export async function findCompany(tx: AppDatabase, id: string): Promise<CompanyRecord | null> {
  const rows = await tx.select().from(company).where(eq(company.id, id)).limit(1);
  const row = rows[0];
  return row ? toCompany(row) : null;
}

export async function findBranch(tx: AppDatabase, id: string): Promise<BranchRecord | null> {
  const rows = await tx.select().from(branch).where(eq(branch.id, id)).limit(1);
  const row = rows[0];
  return row ? toBranch(row) : null;
}

export async function findBranchSetting(
  tx: AppDatabase,
  id: string,
): Promise<OwnedSettingRecord | null> {
  const rows = await tx.select().from(branchSetting).where(eq(branchSetting.id, id)).limit(1);
  const row = rows[0];
  return row ? toBranchSetting(row) : null;
}

export async function findCompanySetting(
  tx: AppDatabase,
  id: string,
): Promise<OwnedSettingRecord | null> {
  const rows = await tx.select().from(companySetting).where(eq(companySetting.id, id)).limit(1);
  const row = rows[0];
  return row ? toCompanySetting(row) : null;
}

/** Hide a company the session list does not include. RLS on this table is tenant-wide. */
export async function findVisibleCompany(
  tx: AppDatabase,
  id: string,
): Promise<CompanyRecord | null> {
  const row = await findCompany(tx, id);
  if (!row) {
    return null;
  }
  const companyIds = await sessionIds(tx, 'app.company_ids');
  return companyIds.includes(row.id) ? row : null;
}

/** Hide a branch the session branch list does not include. RLS on this table is tenant-wide. */
export async function findVisibleBranch(tx: AppDatabase, id: string): Promise<BranchRecord | null> {
  const row = await findBranch(tx, id);
  if (!row) {
    return null;
  }
  const branchIds = await sessionIds(tx, 'app.branch_ids');
  return branchIds.includes(row.id) ? row : null;
}

/** The branches among `ids` that the session branch list includes. An empty list sends no query. */
export async function listVisibleBranchesById(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<BranchRecord[]> {
  if (ids.length === 0) {
    return [];
  }
  const sessionBranchIds = await sessionIds(tx, 'app.branch_ids');
  const visibleIds = ids.filter((id) => sessionBranchIds.includes(id));
  if (visibleIds.length === 0) {
    return [];
  }
  const rows = await tx.select().from(branch).where(inArray(branch.id, visibleIds));
  return rows.map(toBranch);
}

export async function insertCompany(
  tx: AppDatabase,
  input: {
    id: string;
    code: string;
    name: string;
    legalCompany?: LegalCompany | null;
    stamp: WriteStamp;
  },
): Promise<CompanyRecord> {
  await tx.insert(company).values({
    id: input.id,
    ...stampInsert(input.stamp),
    code: input.code,
    name: input.name,
    active: true,
    legalCompany: input.legalCompany ?? null,
  });
  const created = await findCompany(tx, input.id);
  if (!created) {
    throw new Error('The company row was not visible after insert.');
  }
  return created;
}

export async function insertBranch(
  tx: AppDatabase,
  input: {
    id: string;
    companyId: string;
    code: string;
    name: string;
    address?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    timeZone?: string | null;
    legalCompany?: LegalCompany | null;
    stamp: WriteStamp;
  },
): Promise<BranchRecord> {
  await tx.insert(branch).values({
    id: input.id,
    ...stampInsert(input.stamp),
    companyId: input.companyId,
    code: input.code,
    name: input.name,
    active: true,
    address: input.address ?? null,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    timeZone: input.timeZone ?? null,
    legalCompany: input.legalCompany ?? null,
  });
  const created = await findBranch(tx, input.id);
  if (!created) {
    throw new Error('The branch row was not visible after insert.');
  }
  return created;
}

export async function insertBranchSetting(
  tx: AppDatabase,
  input: { id: string; branchId: string; code: string; name: string; stamp: WriteStamp },
): Promise<OwnedSettingRecord> {
  await tx.insert(branchSetting).values({
    id: input.id,
    ...stampInsert(input.stamp),
    branchId: input.branchId,
    code: input.code,
    name: input.name,
    active: true,
  });
  const created = await findBranchSetting(tx, input.id);
  if (!created) {
    throw new Error('The branch setting row was not visible after insert.');
  }
  return created;
}

export async function insertCompanySetting(
  tx: AppDatabase,
  input: { id: string; companyId: string; code: string; name: string; stamp: WriteStamp },
): Promise<OwnedSettingRecord> {
  await tx.insert(companySetting).values({
    id: input.id,
    ...stampInsert(input.stamp),
    companyId: input.companyId,
    code: input.code,
    name: input.name,
    active: true,
  });
  const created = await findCompanySetting(tx, input.id);
  if (!created) {
    throw new Error('The company setting row was not visible after insert.');
  }
  return created;
}

export async function updateCompanyLegalCompany(
  tx: AppDatabase,
  current: { id: string; version: number },
  legalCompany: LegalCompany,
  stamp: WriteStamp,
): Promise<CompanyRecord | 'conflict'> {
  const updated = await tx
    .update(company)
    .set({
      legalCompany,
      ...stampUpdate(stamp),
    })
    .where(and(eq(company.id, current.id), eq(company.version, current.version)))
    .returning({ id: company.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findCompany(tx, current.id);
  return row ?? 'conflict';
}

export async function updateBranchLegalCompany(
  tx: AppDatabase,
  current: { id: string; version: number },
  legalCompany: LegalCompany,
  stamp: WriteStamp,
): Promise<BranchRecord | 'conflict'> {
  const updated = await tx
    .update(branch)
    .set({
      legalCompany,
      ...stampUpdate(stamp),
    })
    .where(and(eq(branch.id, current.id), eq(branch.version, current.version)))
    .returning({ id: branch.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findBranch(tx, current.id);
  return row ?? 'conflict';
}

/** Store the branch IANA zone. The WHERE clause matches the read version. */
export async function updateBranchTimeZone(
  tx: AppDatabase,
  current: { id: string; version: number },
  timeZone: string,
  stamp: WriteStamp,
): Promise<BranchRecord | 'conflict'> {
  const updated = await tx
    .update(branch)
    .set({
      timeZone,
      ...stampUpdate(stamp),
    })
    .where(and(eq(branch.id, current.id), eq(branch.version, current.version)))
    .returning({ id: branch.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findBranch(tx, current.id);
  return row ?? 'conflict';
}

export async function updateBranchSetting(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: { code: string; name: string },
  stamp: WriteStamp,
): Promise<OwnedSettingRecord | 'conflict'> {
  const updated = await tx
    .update(branchSetting)
    .set({
      code: input.code,
      name: input.name,
      ...stampUpdate(stamp),
    })
    .where(and(eq(branchSetting.id, current.id), eq(branchSetting.version, current.version)))
    .returning({ id: branchSetting.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findBranchSetting(tx, current.id);
  return row ?? 'conflict';
}

export async function updateCompanySetting(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: { code: string; name: string },
  stamp: WriteStamp,
): Promise<OwnedSettingRecord | 'conflict'> {
  const updated = await tx
    .update(companySetting)
    .set({
      code: input.code,
      name: input.name,
      ...stampUpdate(stamp),
    })
    .where(and(eq(companySetting.id, current.id), eq(companySetting.version, current.version)))
    .returning({ id: companySetting.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findCompanySetting(tx, current.id);
  return row ?? 'conflict';
}

/** Case-insensitive code match inside the caller's tenant. RLS limits the tenant. */
/** Ids of the active branches, for the plan backfill. */
export async function listActiveBranchIds(tx: AppDatabase): Promise<string[]> {
  const rows = await tx
    .select({ id: branch.id })
    .from(branch)
    .where(eq(branch.active, true))
    .orderBy(asc(branch.id));
  return rows.map((row) => row.id);
}

export async function findBranchByCode(
  tx: AppDatabase,
  code: string,
): Promise<BranchRecord | null> {
  const rows = await tx
    .select()
    .from(branch)
    .where(sql`lower(${branch.code}) = lower(${code})`)
    .limit(1);
  const row = rows[0];
  return row ? toBranch(row) : null;
}

/** Hide a branch the session branch list does not include. */
export async function findVisibleBranchByCode(
  tx: AppDatabase,
  code: string,
): Promise<BranchRecord | null> {
  const row = await findBranchByCode(tx, code);
  if (!row) {
    return null;
  }
  const branchIds = await sessionIds(tx, 'app.branch_ids');
  return branchIds.includes(row.id) ? row : null;
}

export async function updateBranchDetails(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: {
    name: string;
    address: string;
    latitude: number | null;
    longitude: number | null;
    timeZone: string;
    legalCompany: LegalCompany;
  },
  stamp: WriteStamp,
): Promise<BranchRecord | 'conflict'> {
  const updated = await tx
    .update(branch)
    .set({
      name: input.name,
      address: input.address,
      latitude: input.latitude,
      longitude: input.longitude,
      timeZone: input.timeZone,
      legalCompany: input.legalCompany,
      ...stampUpdate(stamp),
    })
    .where(and(eq(branch.id, current.id), eq(branch.version, current.version)))
    .returning({ id: branch.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findBranch(tx, current.id);
  return row ?? 'conflict';
}

export async function updateBranchActive(
  tx: AppDatabase,
  current: { id: string; version: number },
  active: boolean,
  stamp: WriteStamp,
): Promise<BranchRecord | 'conflict'> {
  const updated = await tx
    .update(branch)
    .set({
      active,
      ...stampUpdate(stamp),
    })
    .where(and(eq(branch.id, current.id), eq(branch.version, current.version)))
    .returning({ id: branch.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findBranch(tx, current.id);
  return row ?? 'conflict';
}

export async function listVisibleCompanyOptions(
  tx: AppDatabase,
): Promise<readonly { id: string; code: string; name: string }[]> {
  const companyIds = await sessionIds(tx, 'app.company_ids');
  if (companyIds.length === 0) {
    return [];
  }
  return tx
    .select({ id: company.id, code: company.code, name: company.name })
    .from(company)
    .where(and(inArray(company.id, companyIds), eq(company.active, true)))
    .orderBy(asc(company.code));
}

/** The active branches in the session's scope that belong to the given companies, by company code then branch code. */
export async function listVisibleActiveBranchOptions(
  tx: AppDatabase,
  companyIds: readonly string[],
): Promise<readonly { id: string; code: string; name: string; companyId: string }[]> {
  const branchIds = await sessionIds(tx, 'app.branch_ids');
  if (branchIds.length === 0 || companyIds.length === 0) {
    return [];
  }
  return tx
    .select({
      id: branch.id,
      code: branch.code,
      name: branch.name,
      companyId: branch.companyId,
    })
    .from(branch)
    .innerJoin(company, eq(company.id, branch.companyId))
    .where(
      and(
        inArray(branch.id, branchIds),
        inArray(branch.companyId, [...companyIds]),
        eq(branch.active, true),
      ),
    )
    .orderBy(asc(company.code), asc(branch.code));
}

export interface BranchLabel {
  id: string;
  code: string;
  name: string;
  /** Lets a screen offer the companies by name, from the branches the caller can see. */
  companyId: string;
  companyName: string;
}

/** The time zones of the active branches in the session's scope. Branches with no zone are left out. */
export async function listVisibleBranchTimeZones(tx: AppDatabase): Promise<string[]> {
  const branchIds = await sessionIds(tx, 'app.branch_ids');
  if (branchIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({ zone: branch.timeZone })
    .from(branch)
    .where(and(inArray(branch.id, branchIds), eq(branch.active, true)));
  return rows.flatMap((row) => (row.zone ? [row.zone] : []));
}

/** The branches in the session's scope with their company, for labels. Inactive ones are included. */
export async function listVisibleBranchLabels(tx: AppDatabase): Promise<BranchLabel[]> {
  const branchIds = await sessionIds(tx, 'app.branch_ids');
  if (branchIds.length === 0) {
    return [];
  }
  return tx
    .select({
      id: branch.id,
      code: branch.code,
      name: branch.name,
      companyId: branch.companyId,
      companyName: company.name,
      active: branch.active,
    })
    .from(branch)
    .innerJoin(company, eq(company.id, branch.companyId))
    .where(inArray(branch.id, branchIds))
    .orderBy(asc(branch.code));
}

export async function listVisibleBranches(
  tx: AppDatabase,
  query: BranchListQuery,
): Promise<BranchListResult> {
  const branchIds = await sessionIds(tx, 'app.branch_ids');
  const companyIds = await sessionIds(tx, 'app.company_ids');
  if (branchIds.length === 0 || companyIds.length === 0) {
    return { rows: [], total: 0, activeCount: 0, inactiveCount: 0 };
  }
  if (query.companyId && !companyIds.includes(query.companyId)) {
    return { rows: [], total: 0, activeCount: 0, inactiveCount: 0 };
  }
  const search = branchSearchFilter(query.search);
  const shared = and(
    inArray(branch.id, branchIds),
    inArray(branch.companyId, companyIds),
    query.companyId ? eq(branch.companyId, query.companyId) : undefined,
    search,
  );
  const totals = await tx
    .select({ active: branch.active, total: count() })
    .from(branch)
    .where(shared)
    .groupBy(branch.active);
  let activeCount = 0;
  let inactiveCount = 0;
  for (const row of totals) {
    const total = Number(row.total);
    if (row.active) {
      activeCount = total;
    } else {
      inactiveCount = total;
    }
  }
  const direction = query.sortDirection === 'desc' ? desc : asc;
  const rows = await tx
    .select({ row: branch, companyCode: company.code, companyName: company.name })
    .from(branch)
    .innerJoin(company, eq(branch.companyId, company.id))
    .where(and(shared, eq(branch.active, query.active)))
    .orderBy(direction(branchSort(query.sortField)), asc(branch.code))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return {
    rows: rows.map((item) => ({
      ...toBranch(item.row),
      companyCode: item.companyCode,
      companyName: item.companyName,
    })),
    total: query.active ? activeCount : inactiveCount,
    activeCount,
    inactiveCount,
  };
}

function branchSort(field: BranchListQuery['sortField']): SQL {
  if (field === 'name') {
    return sql`${branch.name}`;
  }
  if (field === 'company') {
    return sql`${company.name}`;
  }
  if (field === 'timeZone') {
    return sql`${branch.timeZone}`;
  }
  if (field === 'registeredName') {
    return sql`${branch.legalCompany}->>'registeredName'`;
  }
  return sql`${branch.code}`;
}

function branchSearchFilter(search: string): SQL | undefined {
  const text = search.trim();
  if (text.length === 0) {
    return undefined;
  }
  const pattern = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  return or(
    sql`${branch.code} ilike ${pattern} escape '\\'`,
    sql`${branch.name} ilike ${pattern} escape '\\'`,
    sql`${branch.legalCompany}->>'registeredName' ilike ${pattern} escape '\\'`,
  );
}

/** Change the branch's company. No other table is written. */
export async function updateBranchCompany(
  tx: AppDatabase,
  current: { id: string; version: number },
  companyId: string,
  stamp: WriteStamp,
): Promise<BranchRecord | 'conflict'> {
  const updated = await tx
    .update(branch)
    .set({
      companyId,
      ...stampUpdate(stamp),
    })
    .where(and(eq(branch.id, current.id), eq(branch.version, current.version)))
    .returning({ id: branch.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findBranch(tx, current.id);
  return row ?? 'conflict';
}

/**
 * A branch created in this transaction is not in the branch list captured at
 * the start. `appendAudit` rejects a branch id outside that list, so the new
 * id is added before the pipeline writes the create audit row.
 */
export async function includeCreatedBranch(tx: AppDatabase, branchId: string): Promise<void> {
  const current = await sessionIds(tx, 'app.branch_ids');
  if (current.includes(branchId)) {
    return;
  }
  await setSessionBranchIds(tx, [...current, branchId]);
}

async function sessionIds(
  tx: AppDatabase,
  name: 'app.branch_ids' | 'app.company_ids',
): Promise<string[]> {
  const raw = await readSessionSetting(tx, name);
  if (!raw) {
    return [];
  }
  return raw.split(',').filter((id) => id.length > 0);
}

function toCompany(row: typeof company.$inferSelect): CompanyRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    code: row.code,
    name: row.name,
    active: row.active,
    legalCompany: legalOrNull(row.legalCompany),
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

/** Case-insensitive code match inside the caller's tenant. RLS limits the tenant. */
export async function findCompanyByCode(
  tx: AppDatabase,
  code: string,
): Promise<CompanyRecord | null> {
  const rows = await tx
    .select()
    .from(company)
    .where(sql`lower(${company.code}) = lower(${code})`)
    .limit(1);
  const row = rows[0];
  return row ? toCompany(row) : null;
}

export async function findVisibleCompanyByCode(
  tx: AppDatabase,
  code: string,
): Promise<CompanyRecord | null> {
  const row = await findCompanyByCode(tx, code);
  if (!row) {
    return null;
  }
  const companyIds = await sessionIds(tx, 'app.company_ids');
  return companyIds.includes(row.id) ? row : null;
}

export async function listActiveBranchesForCompany(
  tx: AppDatabase,
  companyId: string,
): Promise<readonly { id: string; code: string; name: string }[]> {
  return tx
    .select({ id: branch.id, code: branch.code, name: branch.name })
    .from(branch)
    .where(and(eq(branch.companyId, companyId), eq(branch.active, true)))
    .orderBy(asc(branch.code));
}

export async function updateCompanyDetails(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: { name: string; legalCompany: LegalCompany },
  stamp: WriteStamp,
): Promise<CompanyRecord | 'conflict'> {
  const updated = await tx
    .update(company)
    .set({
      name: input.name,
      legalCompany: input.legalCompany,
      ...stampUpdate(stamp),
    })
    .where(and(eq(company.id, current.id), eq(company.version, current.version)))
    .returning({ id: company.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findCompany(tx, current.id);
  return row ?? 'conflict';
}

export async function updateCompanyActive(
  tx: AppDatabase,
  current: { id: string; version: number },
  active: boolean,
  stamp: WriteStamp,
): Promise<CompanyRecord | 'conflict'> {
  const updated = await tx
    .update(company)
    .set({
      active,
      ...stampUpdate(stamp),
    })
    .where(and(eq(company.id, current.id), eq(company.version, current.version)))
    .returning({ id: company.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findCompany(tx, current.id);
  return row ?? 'conflict';
}

export async function listVisibleCompanies(
  tx: AppDatabase,
  query: CompanyListQuery,
): Promise<CompanyListResult> {
  const visibleIds = await sessionIds(tx, 'app.company_ids');
  if (visibleIds.length === 0) {
    return { rows: [], total: 0, activeCount: 0, inactiveCount: 0 };
  }
  const search = searchFilter(query.search);
  const shared = and(inArray(company.id, visibleIds), search);
  const totals = await tx
    .select({ active: company.active, total: count() })
    .from(company)
    .where(shared)
    .groupBy(company.active);
  let activeCount = 0;
  let inactiveCount = 0;
  for (const row of totals) {
    const total = Number(row.total);
    if (row.active) {
      activeCount = total;
    } else {
      inactiveCount = total;
    }
  }
  const activeBranchCounts = tx
    .select({
      companyId: branch.companyId,
      total: count().as('active_branch_count'),
    })
    .from(branch)
    .where(eq(branch.active, true))
    .groupBy(branch.companyId)
    .as('active_branch_counts');
  const activeBranchCount = sql<number>`coalesce(${activeBranchCounts.total}, 0)`.mapWith(Number);
  const direction = query.sortDirection === 'desc' ? desc : asc;
  const sortExpr = sortExpression(query.sortField, activeBranchCount);
  const rows = await tx
    .select({ row: company, activeBranchCount })
    .from(company)
    .leftJoin(activeBranchCounts, eq(company.id, activeBranchCounts.companyId))
    .where(and(shared, eq(company.active, query.active)))
    .orderBy(direction(sortExpr), asc(company.code))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return {
    rows: rows.map((item) => ({
      ...toCompany(item.row),
      activeBranchCount: item.activeBranchCount,
    })),
    total: query.active ? activeCount : inactiveCount,
    activeCount,
    inactiveCount,
  };
}

function sortExpression(
  field: CompanyListQuery['sortField'],
  activeBranchCount: SQL<number>,
): SQL | typeof company.code | typeof company.name {
  if (field === 'name') {
    return company.name;
  }
  if (field === 'registeredName') {
    return sql`${company.legalCompany}->>'registeredName'`;
  }
  if (field === 'activeBranches') {
    return activeBranchCount;
  }
  if (field === 'activeWarehouses') {
    return sql`0`;
  }
  return company.code;
}

function searchFilter(search: string): SQL | undefined {
  const text = search.trim();
  if (text.length === 0) {
    return undefined;
  }
  const pattern = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  return or(
    sql`${company.code} ilike ${pattern} escape '\\'`,
    sql`${company.name} ilike ${pattern} escape '\\'`,
    sql`${company.legalCompany}->>'registeredName' ilike ${pattern} escape '\\'`,
  );
}

function toBranch(row: typeof branch.$inferSelect): BranchRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    companyId: row.companyId,
    code: row.code,
    name: row.name,
    active: row.active,
    address: row.address,
    latitude: row.latitude,
    longitude: row.longitude,
    timeZone: row.timeZone,
    legalCompany: legalOrNull(row.legalCompany),
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function toBranchSetting(row: typeof branchSetting.$inferSelect): OwnedSettingRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    ownerId: row.branchId,
    code: row.code,
    name: row.name,
    active: row.active,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function toCompanySetting(row: typeof companySetting.$inferSelect): OwnedSettingRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    ownerId: row.companyId,
    code: row.code,
    name: row.name,
    active: row.active,
    version: row.version,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

export interface OrganisationRecord {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

/** The tenant's organisation, or null before the first save. RLS hides other tenants. */
export async function findOrganisation(tx: AppDatabase): Promise<OrganisationRecord | null> {
  const rows = await tx.select().from(organisation).limit(1);
  const row = rows[0];
  return row ? toOrganisation(row) : null;
}

export async function insertOrganisation(
  tx: AppDatabase,
  input: { id: string; code: string; name: string; stamp: WriteStamp },
): Promise<OrganisationRecord> {
  await tx.insert(organisation).values({
    id: input.id,
    ...stampInsert(input.stamp),
    code: input.code,
    name: input.name,
  });
  const created = await findOrganisation(tx);
  if (!created) {
    throw new Error('The organisation row was not visible after insert.');
  }
  return created;
}

export async function updateOrganisationName(
  tx: AppDatabase,
  current: { id: string; version: number },
  name: string,
  stamp: WriteStamp,
): Promise<OrganisationRecord | 'conflict'> {
  const updated = await tx
    .update(organisation)
    .set({
      name,
      ...stampUpdate(stamp),
    })
    .where(and(eq(organisation.id, current.id), eq(organisation.version, current.version)))
    .returning({ id: organisation.id });
  if (updated.length === 0) {
    return 'conflict';
  }
  const row = await findOrganisation(tx);
  return row ?? 'conflict';
}

function toOrganisation(row: typeof organisation.$inferSelect): OrganisationRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    code: row.code,
    name: row.name,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function legalOrNull(value: LegalCompany | null): LegalCompany | null {
  if (value === null) {
    return null;
  }
  return legalCompanySchema.parse(value);
}
