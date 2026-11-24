import { and, asc, count, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import type {
  AccountGroupType,
  GroupClassification,
  LedgerKind,
  PartyType,
} from '@loomtiq/contracts';
import { accountGroup, ledger, party } from './schema';

export interface Page {
  readonly limit: number;
  readonly offset: number;
}

interface Stamped {
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface GroupRecord extends Stamped {
  id: string;
  companyId: string;
  number: string;
  name: string;
  classification: GroupClassification;
  groupType: AccountGroupType;
  parentId: string | null;
  active: boolean;
}

export interface LedgerRecord extends Stamped {
  id: string;
  companyId: string;
  kind: LedgerKind;
  code: string;
  name: string;
  groupId: string;
  groupNumber: string;
  groupName: string;
  groupType: AccountGroupType;
  classification: GroupClassification;
  active: boolean;
}

export interface PartyRecord extends Stamped {
  id: string;
  companyId: string;
  partyType: PartyType;
  code: string;
  name: string;
  controlAccountId: string;
  controlAccountCode: string;
  controlAccountName: string;
  active: boolean;
}

/** A search box value as a `contains` pattern. `%`, `_` and `\` in it are matched literally. */
function contains(value: string): string {
  return `%${value.trim().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function statusFilter(column: AnyPgColumn, status: 'all' | 'active' | 'inactive') {
  return status === 'all' ? undefined : eq(column, status === 'active');
}

/* Account groups */

const groupColumns = {
  id: accountGroup.id,
  companyId: accountGroup.companyId,
  number: accountGroup.number,
  name: accountGroup.name,
  classification: accountGroup.classification,
  groupType: accountGroup.groupType,
  parentId: accountGroup.parentId,
  active: accountGroup.active,
  version: accountGroup.version,
  createdAt: accountGroup.createdAt,
  createdBy: accountGroup.createdBy,
  updatedAt: accountGroup.updatedAt,
  updatedBy: accountGroup.updatedBy,
};

type GroupRow = Omit<GroupRecord, 'classification' | 'groupType'> & {
  classification: string;
  groupType: string;
};

function toGroup(row: GroupRow): GroupRecord {
  return {
    ...row,
    classification: row.classification as GroupClassification,
    groupType: row.groupType as AccountGroupType,
  };
}

export async function findGroup(tx: AppDatabase, id: string): Promise<GroupRecord | null> {
  const [row] = await tx.select(groupColumns).from(accountGroup).where(eq(accountGroup.id, id));
  return row ? toGroup(row) : null;
}

export async function groupNumbersOf(
  tx: AppDatabase,
  companyId: string,
  classification: GroupClassification,
): Promise<string[]> {
  const rows = await tx
    .select({ number: accountGroup.number })
    .from(accountGroup)
    .where(
      and(eq(accountGroup.companyId, companyId), eq(accountGroup.classification, classification)),
    );
  return rows.map((row) => row.number);
}

export async function insertGroup(
  tx: AppDatabase,
  input: {
    id: string;
    companyId: string;
    number: string;
    name: string;
    classification: GroupClassification;
    groupType: AccountGroupType;
    parentId: string | null;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(accountGroup).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    companyId: input.companyId,
    number: input.number,
    name: input.name,
    classification: input.classification,
    groupType: input.groupType,
    parentId: input.parentId,
    active: true,
  });
}

export async function updateGroup(
  tx: AppDatabase,
  current: { id: string; version: number },
  change: { name?: string; active?: boolean },
  stamp: WriteStamp,
): Promise<'ok' | 'conflict'> {
  const updated = await tx
    .update(accountGroup)
    .set({
      ...change,
      updatedBy: stamp.actorId,
      updatedAt: stamp.at,
      version: sql`${accountGroup.version} + 1`,
    })
    .where(and(eq(accountGroup.id, current.id), eq(accountGroup.version, current.version)))
    .returning({ id: accountGroup.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export async function listGroups(
  tx: AppDatabase,
  filter: {
    companyId?: string;
    status: 'all' | 'active' | 'inactive';
    search: string;
    classification?: readonly GroupClassification[];
    groupType?: readonly AccountGroupType[];
    parentId?: string | 'none';
  },
  page: Page,
): Promise<{ rows: GroupRecord[]; total: number }> {
  const where = and(
    filter.companyId ? eq(accountGroup.companyId, filter.companyId) : undefined,
    statusFilter(accountGroup.active, filter.status),
    filter.search.trim()
      ? or(
          ilike(accountGroup.number, contains(filter.search)),
          ilike(accountGroup.name, contains(filter.search)),
        )
      : undefined,
    filter.classification
      ? inArray(accountGroup.classification, [...filter.classification])
      : undefined,
    filter.groupType ? inArray(accountGroup.groupType, [...filter.groupType]) : undefined,
    filter.parentId === 'none'
      ? sql`${accountGroup.parentId} is null`
      : filter.parentId
        ? eq(accountGroup.parentId, filter.parentId)
        : undefined,
  );
  const rows = await tx
    .select(groupColumns)
    .from(accountGroup)
    .where(where)
    .orderBy(asc(accountGroup.number), asc(accountGroup.companyId))
    .limit(page.limit)
    .offset(page.offset);
  const [total] = await tx.select({ value: count() }).from(accountGroup).where(where);
  return { rows: rows.map(toGroup), total: total?.value ?? 0 };
}

/** Active child groups of a group. `sample` is the first few, by number. */
export async function activeChildGroups(
  tx: AppDatabase,
  groupId: string,
  limit: number,
): Promise<{ count: number; sample: { id: string; label: string }[] }> {
  const where = and(eq(accountGroup.parentId, groupId), eq(accountGroup.active, true));
  const [total] = await tx.select({ value: count() }).from(accountGroup).where(where);
  const rows = await tx
    .select({ id: accountGroup.id, number: accountGroup.number, name: accountGroup.name })
    .from(accountGroup)
    .where(where)
    .orderBy(asc(accountGroup.number))
    .limit(limit);
  return {
    count: total?.value ?? 0,
    sample: rows.map((row) => ({ id: row.id, label: `${row.number} ${row.name}` })),
  };
}

/** Active ledgers of a group. */
export async function activeLedgersInGroup(
  tx: AppDatabase,
  groupId: string,
  limit: number,
): Promise<{ count: number; sample: { id: string; label: string }[] }> {
  const where = and(eq(ledger.groupId, groupId), eq(ledger.active, true));
  const [total] = await tx.select({ value: count() }).from(ledger).where(where);
  const rows = await tx
    .select({ id: ledger.id, code: ledger.code, name: ledger.name })
    .from(ledger)
    .where(where)
    .orderBy(asc(ledger.code))
    .limit(limit);
  return {
    count: total?.value ?? 0,
    sample: rows.map((row) => ({ id: row.id, label: `${row.code} ${row.name}` })),
  };
}

/* Ledgers */

const ledgerColumns = {
  id: ledger.id,
  companyId: ledger.companyId,
  kind: ledger.kind,
  code: ledger.code,
  name: ledger.name,
  groupId: ledger.groupId,
  groupNumber: accountGroup.number,
  groupName: accountGroup.name,
  groupType: accountGroup.groupType,
  classification: accountGroup.classification,
  active: ledger.active,
  version: ledger.version,
  createdAt: ledger.createdAt,
  createdBy: ledger.createdBy,
  updatedAt: ledger.updatedAt,
  updatedBy: ledger.updatedBy,
};

type LedgerRow = Omit<LedgerRecord, 'kind' | 'groupType' | 'classification'> & {
  kind: string;
  groupType: string;
  classification: string;
};

function toLedger(row: LedgerRow): LedgerRecord {
  return {
    ...row,
    kind: row.kind as LedgerKind,
    groupType: row.groupType as AccountGroupType,
    classification: row.classification as GroupClassification,
  };
}

const ledgerWithGroup = and(
  eq(accountGroup.id, ledger.groupId),
  eq(accountGroup.tenantId, ledger.tenantId),
);

export async function findLedger(tx: AppDatabase, id: string): Promise<LedgerRecord | null> {
  const [row] = await tx
    .select(ledgerColumns)
    .from(ledger)
    .innerJoin(accountGroup, ledgerWithGroup)
    .where(eq(ledger.id, id));
  return row ? toLedger(row) : null;
}

export async function insertLedger(
  tx: AppDatabase,
  input: {
    id: string;
    companyId: string;
    kind: LedgerKind;
    code: string;
    name: string;
    groupId: string;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(ledger).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    companyId: input.companyId,
    kind: input.kind,
    code: input.code,
    name: input.name,
    groupId: input.groupId,
    active: true,
  });
}

export async function updateLedger(
  tx: AppDatabase,
  current: { id: string; version: number },
  change: { name?: string; active?: boolean },
  stamp: WriteStamp,
): Promise<'ok' | 'conflict'> {
  const updated = await tx
    .update(ledger)
    .set({
      ...change,
      updatedBy: stamp.actorId,
      updatedAt: stamp.at,
      version: sql`${ledger.version} + 1`,
    })
    .where(and(eq(ledger.id, current.id), eq(ledger.version, current.version)))
    .returning({ id: ledger.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export interface LedgerFilter {
  companyId?: string;
  status: 'all' | 'active' | 'inactive';
  search: string;
  kind?: LedgerKind;
  groupId?: string;
  groupType?: readonly AccountGroupType[];
  classification?: readonly GroupClassification[];
}

export async function listLedgers(
  tx: AppDatabase,
  filter: LedgerFilter,
  page: Page,
): Promise<{ rows: LedgerRecord[]; total: number }> {
  const where = and(
    ledgerWithGroup,
    filter.companyId ? eq(ledger.companyId, filter.companyId) : undefined,
    statusFilter(ledger.active, filter.status),
    filter.search.trim()
      ? or(ilike(ledger.code, contains(filter.search)), ilike(ledger.name, contains(filter.search)))
      : undefined,
    filter.kind ? eq(ledger.kind, filter.kind) : undefined,
    filter.groupId ? eq(ledger.groupId, filter.groupId) : undefined,
    filter.groupType ? inArray(accountGroup.groupType, [...filter.groupType]) : undefined,
    filter.classification
      ? inArray(accountGroup.classification, [...filter.classification])
      : undefined,
  );
  const rows = await tx
    .select(ledgerColumns)
    .from(ledger)
    .innerJoin(accountGroup, ledgerWithGroup)
    .where(where)
    .orderBy(asc(ledger.code), asc(ledger.companyId))
    .limit(page.limit)
    .offset(page.offset);
  const [total] = await tx
    .select({ value: count() })
    .from(ledger)
    .innerJoin(accountGroup, ledgerWithGroup)
    .where(where);
  return { rows: rows.map(toLedger), total: total?.value ?? 0 };
}

/** Active parties under a control account. */
export async function activePartiesUnder(
  tx: AppDatabase,
  controlAccountId: string,
  limit: number,
): Promise<{ count: number; sample: { id: string; label: string }[] }> {
  const where = and(eq(party.controlAccountId, controlAccountId), eq(party.active, true));
  const [total] = await tx.select({ value: count() }).from(party).where(where);
  const rows = await tx
    .select({ id: party.id, code: party.code, name: party.name })
    .from(party)
    .where(where)
    .orderBy(asc(party.code))
    .limit(limit);
  return {
    count: total?.value ?? 0,
    sample: rows.map((row) => ({ id: row.id, label: `${row.code} ${row.name}` })),
  };
}

/* Parties */

const control = ledger;

const partyColumns = {
  id: party.id,
  companyId: party.companyId,
  partyType: party.partyType,
  code: party.code,
  name: party.name,
  controlAccountId: party.controlAccountId,
  controlAccountCode: control.code,
  controlAccountName: control.name,
  active: party.active,
  version: party.version,
  createdAt: party.createdAt,
  createdBy: party.createdBy,
  updatedAt: party.updatedAt,
  updatedBy: party.updatedBy,
};

type PartyRow = Omit<PartyRecord, 'partyType'> & { partyType: string };

function toParty(row: PartyRow): PartyRecord {
  return { ...row, partyType: row.partyType as PartyType };
}

const partyWithControl = and(
  eq(control.id, party.controlAccountId),
  eq(control.tenantId, party.tenantId),
);

export async function findParty(tx: AppDatabase, id: string): Promise<PartyRecord | null> {
  const [row] = await tx
    .select(partyColumns)
    .from(party)
    .innerJoin(control, partyWithControl)
    .where(eq(party.id, id));
  return row ? toParty(row) : null;
}

export async function insertParty(
  tx: AppDatabase,
  input: {
    id: string;
    companyId: string;
    partyType: PartyType;
    code: string;
    name: string;
    controlAccountId: string;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(party).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    companyId: input.companyId,
    partyType: input.partyType,
    code: input.code,
    name: input.name,
    controlAccountId: input.controlAccountId,
    active: true,
  });
}

export async function updateParty(
  tx: AppDatabase,
  current: { id: string; version: number },
  change: { name?: string; active?: boolean },
  stamp: WriteStamp,
): Promise<'ok' | 'conflict'> {
  const updated = await tx
    .update(party)
    .set({
      ...change,
      updatedBy: stamp.actorId,
      updatedAt: stamp.at,
      version: sql`${party.version} + 1`,
    })
    .where(and(eq(party.id, current.id), eq(party.version, current.version)))
    .returning({ id: party.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export interface PartyFilter {
  companyId?: string;
  status: 'all' | 'active' | 'inactive';
  search: string;
  partyType?: readonly PartyType[];
  controlAccountId?: string;
}

export async function listParties(
  tx: AppDatabase,
  filter: PartyFilter,
  page: Page,
): Promise<{ rows: PartyRecord[]; total: number }> {
  const where = and(
    partyWithControl,
    filter.companyId ? eq(party.companyId, filter.companyId) : undefined,
    statusFilter(party.active, filter.status),
    filter.search.trim()
      ? or(ilike(party.code, contains(filter.search)), ilike(party.name, contains(filter.search)))
      : undefined,
    filter.partyType ? inArray(party.partyType, [...filter.partyType]) : undefined,
    filter.controlAccountId ? eq(party.controlAccountId, filter.controlAccountId) : undefined,
  );
  const rows = await tx
    .select(partyColumns)
    .from(party)
    .innerJoin(control, partyWithControl)
    .where(where)
    .orderBy(asc(party.code), asc(party.companyId))
    .limit(page.limit)
    .offset(page.offset);
  const [total] = await tx
    .select({ value: count() })
    .from(party)
    .innerJoin(control, partyWithControl)
    .where(where);
  return { rows: rows.map(toParty), total: total?.value ?? 0 };
}
