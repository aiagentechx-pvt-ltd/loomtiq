import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { UnitLevel } from '@loomtiq/contracts';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { branch, company, unit, unitLink } from './schema';

export interface UnitRecord {
  id: string;
  level: UnitLevel;
  /** Stored code. Null for company and branch units and for hidden units. */
  code: string | null;
  name: string | null;
  hidden: boolean;
  activeFrom: string;
  inactiveFrom: string | null;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

/** A unit with the code and name shown to people. Company and branch read them from their own rows. */
export interface UnitView extends UnitRecord {
  displayCode: string | null;
  displayName: string | null;
}

export interface LinkRecord {
  id: string;
  childId: string;
  childLevel: UnitLevel;
  parentId: string;
  parentLevel: UnitLevel;
  validFrom: string;
  validTo: string | null;
  createdAt: Date;
  createdBy: string;
}

export const displayColumns = {
  displayCode: sql<string | null>`coalesce(${unit.code}, ${company.code}, ${branch.code})`,
  displayName: sql<string | null>`coalesce(${unit.name}, ${company.name}, ${branch.name})`,
};

export async function findUnit(tx: AppDatabase, id: string): Promise<UnitView | null> {
  const rows = await tx
    .select({ row: unit, ...displayColumns })
    .from(unit)
    .leftJoin(company, eq(company.id, unit.id))
    .leftJoin(branch, eq(branch.id, unit.id))
    .where(eq(unit.id, id))
    .limit(1);
  const found = rows[0];
  return found ? toView(found.row, found.displayCode, found.displayName) : null;
}

/** The unit rows for these ids, without their code and name. Another tenant's ids are not visible. */
export async function listUnitsById(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<UnitRecord[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await tx
    .select()
    .from(unit)
    .where(inArray(unit.id, [...ids]));
  return rows.map(toRecord);
}

export async function listUnits(tx: AppDatabase): Promise<UnitView[]> {
  const rows = await tx
    .select({ row: unit, ...displayColumns })
    .from(unit)
    .leftJoin(company, eq(company.id, unit.id))
    .leftJoin(branch, eq(branch.id, unit.id))
    .orderBy(
      asc(unit.level),
      asc(sql`lower(coalesce(${unit.code}, ${company.code}, ${branch.code}))`),
    );
  return rows.map((found) => toView(found.row, found.displayCode, found.displayName));
}

/** Every code already taken at one level, inactive units included. Company and branch codes live on their own rows. */
export async function listLevelCodes(
  tx: AppDatabase,
  level: UnitLevel,
): Promise<{ code: string; name: string }[]> {
  if (level === 'company') {
    return tx.select({ code: company.code, name: company.name }).from(company);
  }
  if (level === 'branch') {
    return tx.select({ code: branch.code, name: branch.name }).from(branch);
  }
  const rows = await tx
    .select({ code: unit.code, name: unit.name })
    .from(unit)
    .where(and(eq(unit.level, level), sql`${unit.code} is not null`));
  return rows.flatMap((row) => (row.code && row.name ? [{ code: row.code, name: row.name }] : []));
}

export async function findCodeHolder(
  tx: AppDatabase,
  level: UnitLevel,
  code: string,
): Promise<{ code: string; name: string } | null> {
  const lowered = code.toLowerCase();
  const rows = await listLevelCodes(tx, level);
  return rows.find((row) => row.code.toLowerCase() === lowered) ?? null;
}

export async function insertUnit(
  tx: AppDatabase,
  input: {
    id: string;
    level: UnitLevel;
    code: string | null;
    name: string | null;
    hidden: boolean;
    activeFrom: string;
    /** For a hidden unit, the parent it fills the level under. */
    defaultFor?: string | null;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(unit).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    level: input.level,
    code: input.code,
    name: input.name,
    hidden: input.hidden,
    activeFrom: input.activeFrom,
    defaultFor: input.defaultFor ?? null,
  });
}

/**
 * Insert the hidden default child of a parent. Two writers can race for it: the unique index
 * on (tenant_id, default_for) lets one win, and the other reads the winner. Returns whether
 * this call inserted the row.
 */
export async function insertHiddenUnit(
  tx: AppDatabase,
  input: {
    id: string;
    level: UnitLevel;
    parentId: string;
    activeFrom: string;
    stamp: WriteStamp;
  },
): Promise<boolean> {
  const inserted = await tx
    .insert(unit)
    .values({
      id: input.id,
      ...stampInsert({ ...input.stamp, version: 1 }),
      level: input.level,
      code: null,
      name: null,
      hidden: true,
      activeFrom: input.activeFrom,
      defaultFor: input.parentId,
    })
    .onConflictDoNothing()
    .returning({ id: unit.id });
  return inserted.length > 0;
}

export async function setUnitInactiveFrom(
  tx: AppDatabase,
  current: { id: string; version: number },
  inactiveFrom: string | null,
  stamp: WriteStamp,
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(unit)
    .set({
      inactiveFrom,
      updatedBy: stamp.actorId,
      updatedAt: stamp.at,
      version: sql`${unit.version} + 1`,
    })
    .where(and(eq(unit.id, current.id), eq(unit.version, current.version)))
    .returning({ id: unit.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export async function insertLink(
  tx: AppDatabase,
  input: {
    id: string;
    childId: string;
    childLevel: UnitLevel;
    parentId: string;
    parentLevel: UnitLevel;
    validFrom: string;
    validTo?: string | null;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(unitLink).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    childId: input.childId,
    childLevel: input.childLevel,
    parentId: input.parentId,
    parentLevel: input.parentLevel,
    validFrom: input.validFrom,
    validTo: input.validTo ?? null,
  });
}

/** Bump a unit's version and audit stamp when only its links changed. */
export async function touchUnit(
  tx: AppDatabase,
  current: { id: string; version: number },
  stamp: WriteStamp,
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(unit)
    .set({ updatedBy: stamp.actorId, updatedAt: stamp.at, version: sql`${unit.version} + 1` })
    .where(and(eq(unit.id, current.id), eq(unit.version, current.version)))
    .returning({ id: unit.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

/** Ends a link on `validTo`, which is the first day it no longer applies. */
export async function endLink(
  tx: AppDatabase,
  linkId: string,
  validTo: string,
  stamp: WriteStamp,
): Promise<void> {
  await tx
    .update(unitLink)
    .set({
      validTo,
      updatedBy: stamp.actorId,
      updatedAt: stamp.at,
      version: sql`${unitLink.version} + 1`,
    })
    .where(eq(unitLink.id, linkId));
}

/**
 * The newest link of a child, which may start in the future. A link that was emptied
 * (valid_to = valid_from) never applied on any day and is skipped.
 */
export async function findLatestLink(tx: AppDatabase, childId: string): Promise<LinkRecord | null> {
  const rows = await tx
    .select()
    .from(unitLink)
    .where(
      and(
        eq(unitLink.childId, childId),
        or(isNull(unitLink.validTo), gt(unitLink.validTo, unitLink.validFrom)),
      ),
    )
    .orderBy(sql`${unitLink.validFrom} desc`, sql`${unitLink.createdAt} desc`)
    .limit(1);
  const row = rows[0];
  return row ? toLink(row) : null;
}

export async function listLinksOf(tx: AppDatabase, childId: string): Promise<LinkRecord[]> {
  const rows = await tx
    .select()
    .from(unitLink)
    .where(eq(unitLink.childId, childId))
    .orderBy(asc(unitLink.validFrom));
  return rows.map(toLink);
}

/** Links that apply on a date, for every child, so the tree is read in one query. */
export async function listLinksAt(tx: AppDatabase, date: string): Promise<LinkRecord[]> {
  const rows = await tx.select().from(unitLink).where(appliesOn(date));
  return rows.map(toLink);
}

/** Links that start after a date, for units that are not placed yet. */
export async function listLinksStartingAfter(tx: AppDatabase, date: string): Promise<LinkRecord[]> {
  const rows = await tx
    .select()
    .from(unitLink)
    .where(
      and(
        gt(unitLink.validFrom, date),
        or(isNull(unitLink.validTo), gt(unitLink.validTo, unitLink.validFrom)),
      ),
    )
    .orderBy(asc(unitLink.validFrom));
  return rows.map(toLink);
}

/**
 * Children of a parent whose link is still open after a date (valid_to is null or later),
 * including links that have not started yet. Hidden units included.
 */
export async function listChildrenOpenAfter(
  tx: AppDatabase,
  parentId: string,
  date: string,
): Promise<UnitView[]> {
  const rows = await tx
    .select({ row: unit, ...displayColumns })
    .from(unitLink)
    .innerJoin(unit, eq(unit.id, unitLink.childId))
    .leftJoin(company, eq(company.id, unit.id))
    .leftJoin(branch, eq(branch.id, unit.id))
    .where(
      and(
        eq(unitLink.parentId, parentId),
        or(isNull(unitLink.validTo), gt(unitLink.validTo, date)),
        or(isNull(unitLink.validTo), gt(unitLink.validTo, unitLink.validFrom)),
      ),
    );
  return rows.map((found) => toView(found.row, found.displayCode, found.displayName));
}

/** Every child of a parent on a date, hidden units included. */
export async function listChildrenAt(
  tx: AppDatabase,
  parentId: string,
  date: string,
): Promise<UnitView[]> {
  const rows = await tx
    .select({ row: unit, ...displayColumns })
    .from(unitLink)
    .innerJoin(unit, eq(unit.id, unitLink.childId))
    .leftJoin(company, eq(company.id, unit.id))
    .leftJoin(branch, eq(branch.id, unit.id))
    .where(and(eq(unitLink.parentId, parentId), appliesOn(date)));
  return rows.map((found) => toView(found.row, found.displayCode, found.displayName));
}

/** The hidden default child under a parent, if one exists. */
export async function findHiddenChild(
  tx: AppDatabase,
  parentId: string,
): Promise<UnitRecord | null> {
  const rows = await tx
    .select({ row: unit })
    .from(unit)
    .where(and(eq(unit.defaultFor, parentId), eq(unit.hidden, true)))
    .limit(1);
  const found = rows[0];
  return found ? toRecord(found.row) : null;
}

function appliesOn(date: string) {
  return and(
    lte(unitLink.validFrom, date),
    or(isNull(unitLink.validTo), gt(unitLink.validTo, date)),
  );
}

function toRecord(row: typeof unit.$inferSelect): UnitRecord {
  return {
    id: row.id,
    level: row.level as UnitLevel,
    code: row.code,
    name: row.name,
    hidden: row.hidden,
    activeFrom: row.activeFrom,
    inactiveFrom: row.inactiveFrom,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

export function toView(
  row: typeof unit.$inferSelect,
  displayCode: string | null,
  displayName: string | null,
): UnitView {
  return { ...toRecord(row), displayCode, displayName };
}

function toLink(row: typeof unitLink.$inferSelect): LinkRecord {
  return {
    id: row.id,
    childId: row.childId,
    childLevel: row.childLevel as UnitLevel,
    parentId: row.parentId,
    parentLevel: row.parentLevel as UnitLevel,
    validFrom: row.validFrom,
    validTo: row.validTo,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
  };
}

/** IANA zones of these branches. A branch without a zone is left out. */
export async function listBranchTimeZones(
  tx: AppDatabase,
  branchIds: readonly string[],
): Promise<string[]> {
  if (branchIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({ zone: branch.timeZone })
    .from(branch)
    .where(inArray(branch.id, [...branchIds]));
  return rows.flatMap((row) => (row.zone ? [row.zone] : []));
}
