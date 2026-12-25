import { and, asc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import {
  globalList,
  globalValue,
  place,
  placeLevel,
  unitConversion,
  unitOfMeasure,
} from './schema';

export type StatusFilter = 'active' | 'inactive' | 'all';

export interface Paging {
  readonly page: number;
  readonly pageSize: number;
}

export interface Audit {
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

/** `%`, `_` and `\` in a search term match themselves. */
function contains(column: Parameters<typeof ilike>[0], term: string): SQL {
  return ilike(column, `%${term.trim().replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
}

function statusWhere(column: Parameters<typeof eq>[0], status: StatusFilter): SQL | undefined {
  if (status === 'all') {
    return undefined;
  }
  return eq(column, status === 'active');
}

function audit(row: Audit): Audit {
  return {
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

// ---------------------------------------------------------------- global master

export interface GlobalListRecord extends Audit {
  id: string;
  code: string;
  name: string;
  requiresGroup: boolean;
}

export interface GlobalValueRecord extends Audit {
  id: string;
  listId: string;
  listCode: string;
  code: string;
  name: string;
  sequence: number;
  remarks: string | null;
  groupCode: string | null;
  active: boolean;
}

export async function findList(tx: AppDatabase, code: string): Promise<GlobalListRecord | null> {
  const rows = await tx
    .select()
    .from(globalList)
    .where(sql`lower(${globalList.code}) = lower(${code})`)
    .limit(1);
  const row = rows[0];
  return row
    ? {
        ...audit(row),
        id: row.id,
        code: row.code,
        name: row.name,
        requiresGroup: row.requiresGroup,
      }
    : null;
}

export async function insertList(
  tx: AppDatabase,
  input: { id: string; code: string; name: string; requiresGroup: boolean; stamp: WriteStamp },
): Promise<void> {
  await tx.insert(globalList).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    code: input.code,
    name: input.name,
    requiresGroup: input.requiresGroup,
  });
}

export async function listListsWithCounts(
  tx: AppDatabase,
): Promise<
  {
    code: string;
    name: string;
    requiresGroup: boolean;
    valueCount: number;
    activeValueCount: number;
  }[]
> {
  const rows = await tx
    .select({
      code: globalList.code,
      name: globalList.name,
      requiresGroup: globalList.requiresGroup,
      valueCount: sql<number>`count(${globalValue.id})::int`,
      activeValueCount: sql<number>`(count(${globalValue.id}) filter (where ${globalValue.active}))::int`,
    })
    .from(globalList)
    .leftJoin(
      globalValue,
      and(eq(globalValue.tenantId, globalList.tenantId), eq(globalValue.listId, globalList.id)),
    )
    .groupBy(globalList.id)
    .orderBy(asc(globalList.code));
  return rows;
}

const valueColumns = {
  id: globalValue.id,
  listId: globalValue.listId,
  listCode: globalList.code,
  code: globalValue.code,
  name: globalValue.name,
  sequence: globalValue.sequence,
  remarks: globalValue.remarks,
  groupCode: globalValue.groupCode,
  active: globalValue.active,
  version: globalValue.version,
  createdAt: globalValue.createdAt,
  createdBy: globalValue.createdBy,
  updatedAt: globalValue.updatedAt,
  updatedBy: globalValue.updatedBy,
};

function valueFrom(tx: AppDatabase) {
  return tx
    .select(valueColumns)
    .from(globalValue)
    .innerJoin(
      globalList,
      and(eq(globalList.tenantId, globalValue.tenantId), eq(globalList.id, globalValue.listId)),
    );
}

export async function findValueByCode(
  tx: AppDatabase,
  listId: string,
  code: string,
): Promise<GlobalValueRecord | null> {
  const rows = await valueFrom(tx)
    .where(and(eq(globalValue.listId, listId), sql`lower(${globalValue.code}) = lower(${code})`))
    .limit(1);
  return rows[0] ?? null;
}

export async function findValueById(
  tx: AppDatabase,
  id: string,
): Promise<GlobalValueRecord | null> {
  const rows = await valueFrom(tx).where(eq(globalValue.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function findValueByGroup(
  tx: AppDatabase,
  listId: string,
  groupCode: string,
): Promise<GlobalValueRecord | null> {
  const rows = await valueFrom(tx)
    .where(and(eq(globalValue.listId, listId), eq(globalValue.groupCode, groupCode)))
    .limit(1);
  return rows[0] ?? null;
}

export async function nextSequence(tx: AppDatabase, listId: string): Promise<number> {
  const rows = await tx
    .select({ top: sql<number | null>`max(${globalValue.sequence})` })
    .from(globalValue)
    .where(eq(globalValue.listId, listId));
  return (rows[0]?.top ?? 0) + 1;
}

export async function insertValue(
  tx: AppDatabase,
  input: {
    id: string;
    listId: string;
    code: string;
    name: string;
    sequence: number;
    remarks: string | null;
    groupCode: string | null;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(globalValue).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    listId: input.listId,
    code: input.code,
    name: input.name,
    sequence: input.sequence,
    remarks: input.remarks,
    groupCode: input.groupCode,
    active: true,
  });
}

export async function updateValue(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: { name: string; sequence: number; remarks: string | null; active: boolean },
  stamp: WriteStamp,
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(globalValue)
    .set({ ...input, ...stampUpdate(stamp) })
    .where(and(eq(globalValue.id, current.id), eq(globalValue.version, current.version)))
    .returning({ id: globalValue.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export async function pageValues(
  tx: AppDatabase,
  listId: string,
  filter: { status: StatusFilter; search: string } & Paging,
): Promise<{ rows: GlobalValueRecord[]; total: number }> {
  const where = and(
    eq(globalValue.listId, listId),
    statusWhere(globalValue.active, filter.status),
    filter.search.trim() === ''
      ? undefined
      : or(contains(globalValue.code, filter.search), contains(globalValue.name, filter.search)),
  );
  const rows = await valueFrom(tx)
    .where(where)
    .orderBy(asc(globalValue.sequence), asc(sql`lower(${globalValue.code})`))
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  const total = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(globalValue)
    .where(where);
  return { rows, total: total[0]?.total ?? 0 };
}

// ----------------------------------------------------------------------- places

export interface PlaceLevelRecord {
  countryCode: string;
  key: string;
  depth: number;
  name: string;
  placeType: string | null;
}

export interface PlaceRecord extends Audit {
  id: string;
  countryCode: string;
  level: string;
  levelName: string;
  levelDepth: number;
  parentId: string | null;
  parentName: string | null;
  code: string;
  name: string;
  active: boolean;
}

export async function listLevels(
  tx: AppDatabase,
  countryCode: string,
): Promise<PlaceLevelRecord[]> {
  return tx
    .select({
      countryCode: placeLevel.countryCode,
      key: placeLevel.key,
      depth: placeLevel.depth,
      name: placeLevel.name,
      placeType: placeLevel.placeType,
    })
    .from(placeLevel)
    .where(eq(placeLevel.countryCode, countryCode))
    .orderBy(asc(placeLevel.depth));
}

export async function insertLevel(
  tx: AppDatabase,
  input: { id: string; level: Omit<PlaceLevelRecord, never>; stamp: WriteStamp },
): Promise<void> {
  await tx.insert(placeLevel).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    countryCode: input.level.countryCode,
    key: input.level.key,
    depth: input.level.depth,
    name: input.level.name,
    placeType: input.level.placeType,
  });
}

const parent = alias(place, 'parent');

const placeColumns = {
  id: place.id,
  countryCode: place.countryCode,
  level: place.level,
  levelName: placeLevel.name,
  levelDepth: placeLevel.depth,
  parentId: place.parentId,
  parentName: parent.name,
  code: place.code,
  name: place.name,
  active: place.active,
  version: place.version,
  createdAt: place.createdAt,
  createdBy: place.createdBy,
  updatedAt: place.updatedAt,
  updatedBy: place.updatedBy,
};

function placeFrom(tx: AppDatabase) {
  return tx
    .select(placeColumns)
    .from(place)
    .innerJoin(
      placeLevel,
      and(
        eq(placeLevel.tenantId, place.tenantId),
        eq(placeLevel.countryCode, place.countryCode),
        eq(placeLevel.key, place.level),
      ),
    )
    .leftJoin(parent, and(eq(parent.tenantId, place.tenantId), eq(parent.id, place.parentId)));
}

export async function findPlace(tx: AppDatabase, id: string): Promise<PlaceRecord | null> {
  const rows = await placeFrom(tx).where(eq(place.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function findChildByCode(
  tx: AppDatabase,
  parentId: string | null,
  code: string,
): Promise<PlaceRecord | null> {
  const rows = await placeFrom(tx)
    .where(
      and(
        parentId === null ? isNull(place.parentId) : eq(place.parentId, parentId),
        sql`lower(${place.code}) = lower(${code})`,
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function insertPlace(
  tx: AppDatabase,
  input: {
    id: string;
    countryCode: string;
    level: string;
    parentId: string | null;
    code: string;
    name: string;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(place).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    countryCode: input.countryCode,
    level: input.level,
    parentId: input.parentId,
    code: input.code,
    name: input.name,
    active: true,
  });
}

export async function updatePlace(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: { name: string; active: boolean },
  stamp: WriteStamp,
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(place)
    .set({ ...input, ...stampUpdate(stamp) })
    .where(and(eq(place.id, current.id), eq(place.version, current.version)))
    .returning({ id: place.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export interface PlaceFilter extends Paging {
  /** `undefined` is any parent. `null` is the places with no parent (the countries). */
  parentId?: string | null;
  level?: string;
  status: StatusFilter;
  search: string;
}

export async function pagePlaces(
  tx: AppDatabase,
  filter: PlaceFilter,
): Promise<{ rows: PlaceRecord[]; total: number }> {
  const where = and(
    filter.parentId === undefined
      ? undefined
      : filter.parentId === null
        ? isNull(place.parentId)
        : eq(place.parentId, filter.parentId),
    filter.level === undefined ? undefined : eq(place.level, filter.level),
    statusWhere(place.active, filter.status),
    filter.search.trim() === ''
      ? undefined
      : or(contains(place.code, filter.search), contains(place.name, filter.search)),
  );
  const rows = await placeFrom(tx)
    .where(where)
    .orderBy(asc(place.name), asc(sql`lower(${place.code})`))
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  const total = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(place)
    .where(where);
  return { rows, total: total[0]?.total ?? 0 };
}

export async function countActiveChildren(tx: AppDatabase, id: string): Promise<number> {
  const rows = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(place)
    .where(and(eq(place.parentId, id), eq(place.active, true)));
  return rows[0]?.total ?? 0;
}

export async function sampleActiveChildren(
  tx: AppDatabase,
  id: string,
  limit: number,
): Promise<{ id: string; label: string }[]> {
  const rows = await tx
    .select({ id: place.id, name: place.name, code: place.code })
    .from(place)
    .where(and(eq(place.parentId, id), eq(place.active, true)))
    .orderBy(asc(place.name))
    .limit(limit);
  return rows.map((row) => ({ id: row.id, label: `${row.name} (${row.code})` }));
}

// ------------------------------------------------------------------------ units

export interface UnitRecord extends Audit {
  id: string;
  code: string;
  name: string;
  standardCode: string;
  active: boolean;
}

function unitRecord(row: typeof unitOfMeasure.$inferSelect): UnitRecord {
  return {
    ...audit(row),
    id: row.id,
    code: row.code,
    name: row.name,
    standardCode: row.standardCode,
    active: row.active,
  };
}

export async function findUnit(tx: AppDatabase, id: string): Promise<UnitRecord | null> {
  const rows = await tx.select().from(unitOfMeasure).where(eq(unitOfMeasure.id, id)).limit(1);
  return rows[0] ? unitRecord(rows[0]) : null;
}

export async function findUnitCodes(
  tx: AppDatabase,
  unitIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await tx
    .select({ id: unitOfMeasure.id, code: unitOfMeasure.code })
    .from(unitOfMeasure)
    .where(inArray(unitOfMeasure.id, [...unitIds]));
  return new Map(rows.map((row) => [row.id, row.code]));
}

export async function findUnitByCode(tx: AppDatabase, code: string): Promise<UnitRecord | null> {
  const rows = await tx
    .select()
    .from(unitOfMeasure)
    .where(sql`lower(${unitOfMeasure.code}) = lower(${code})`)
    .limit(1);
  return rows[0] ? unitRecord(rows[0]) : null;
}

export interface UnitCodeRow {
  id: string;
  code: string;
  standardCode: string;
  active: boolean;
}

/** Units whose code matches any of the codes, ignoring case, in one query. */
export async function findUnitsByCodes(
  tx: AppDatabase,
  codes: readonly string[],
): Promise<UnitCodeRow[]> {
  return tx
    .select({
      id: unitOfMeasure.id,
      code: unitOfMeasure.code,
      standardCode: unitOfMeasure.standardCode,
      active: unitOfMeasure.active,
    })
    .from(unitOfMeasure)
    .where(
      inArray(
        sql`lower(${unitOfMeasure.code})`,
        codes.map((code) => code.toLowerCase()),
      ),
    );
}

export async function insertUnit(
  tx: AppDatabase,
  input: { id: string; code: string; name: string; standardCode: string; stamp: WriteStamp },
): Promise<void> {
  await tx.insert(unitOfMeasure).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    code: input.code,
    name: input.name,
    standardCode: input.standardCode,
    active: true,
  });
}

export async function updateUnit(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: { name: string; active: boolean },
  stamp: WriteStamp,
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(unitOfMeasure)
    .set({ ...input, ...stampUpdate(stamp) })
    .where(and(eq(unitOfMeasure.id, current.id), eq(unitOfMeasure.version, current.version)))
    .returning({ id: unitOfMeasure.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export async function pageUnits(
  tx: AppDatabase,
  filter: {
    status: StatusFilter;
    search: string;
    /** The standard codes of the wanted dimension. `undefined` is any. */
    standardCodes?: readonly string[];
  } & Paging,
): Promise<{ rows: UnitRecord[]; total: number }> {
  const where = and(
    statusWhere(unitOfMeasure.active, filter.status),
    filter.standardCodes === undefined
      ? undefined
      : inArray(unitOfMeasure.standardCode, [...filter.standardCodes]),
    filter.search.trim() === ''
      ? undefined
      : or(
          contains(unitOfMeasure.code, filter.search),
          contains(unitOfMeasure.name, filter.search),
        ),
  );
  const rows = await tx
    .select()
    .from(unitOfMeasure)
    .where(where)
    .orderBy(asc(sql`lower(${unitOfMeasure.code})`))
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  const total = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(unitOfMeasure)
    .where(where);
  return { rows: rows.map(unitRecord), total: total[0]?.total ?? 0 };
}

// ------------------------------------------------------------------ conversions

export interface ConversionRecord extends Audit {
  id: string;
  itemId: string;
  fromUnitId: string;
  fromCode: string;
  fromActive: boolean;
  toUnitId: string;
  toCode: string;
  toActive: boolean;
  factor: string;
  active: boolean;
}

const fromUnit = alias(unitOfMeasure, 'from_unit');
const toUnit = alias(unitOfMeasure, 'to_unit');

const conversionColumns = {
  id: unitConversion.id,
  itemId: unitConversion.itemId,
  fromUnitId: unitConversion.fromUnitId,
  fromCode: fromUnit.code,
  fromActive: fromUnit.active,
  toUnitId: unitConversion.toUnitId,
  toCode: toUnit.code,
  toActive: toUnit.active,
  factor: unitConversion.factor,
  active: unitConversion.active,
  version: unitConversion.version,
  createdAt: unitConversion.createdAt,
  createdBy: unitConversion.createdBy,
  updatedAt: unitConversion.updatedAt,
  updatedBy: unitConversion.updatedBy,
};

function conversionFrom(tx: AppDatabase) {
  return tx
    .select(conversionColumns)
    .from(unitConversion)
    .innerJoin(
      fromUnit,
      and(
        eq(fromUnit.tenantId, unitConversion.tenantId),
        eq(fromUnit.id, unitConversion.fromUnitId),
      ),
    )
    .innerJoin(
      toUnit,
      and(eq(toUnit.tenantId, unitConversion.tenantId), eq(toUnit.id, unitConversion.toUnitId)),
    );
}

export async function findConversion(
  tx: AppDatabase,
  id: string,
): Promise<ConversionRecord | null> {
  const rows = await conversionFrom(tx).where(eq(unitConversion.id, id)).limit(1);
  return rows[0] ?? null;
}

/** The conversion for the item and the pair of units, in either direction. */
export async function findConversionPair(
  tx: AppDatabase,
  itemId: string,
  unitA: string,
  unitB: string,
): Promise<ConversionRecord | null> {
  const rows = await conversionFrom(tx)
    .where(
      and(
        eq(unitConversion.itemId, itemId),
        or(
          and(eq(unitConversion.fromUnitId, unitA), eq(unitConversion.toUnitId, unitB)),
          and(eq(unitConversion.fromUnitId, unitB), eq(unitConversion.toUnitId, unitA)),
        ),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function insertConversion(
  tx: AppDatabase,
  input: {
    id: string;
    itemId: string;
    fromUnitId: string;
    toUnitId: string;
    factor: string;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(unitConversion).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    itemId: input.itemId,
    fromUnitId: input.fromUnitId,
    toUnitId: input.toUnitId,
    factor: input.factor,
    active: true,
  });
}

export async function updateConversion(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: { factor: string; active: boolean },
  stamp: WriteStamp,
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(unitConversion)
    .set({ ...input, ...stampUpdate(stamp) })
    .where(and(eq(unitConversion.id, current.id), eq(unitConversion.version, current.version)))
    .returning({ id: unitConversion.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export async function pageConversions(
  tx: AppDatabase,
  filter: {
    itemId?: string;
    status: StatusFilter;
    search: string;
    /** Only conversions whose two units are both active. */
    bothUnitsActive?: boolean;
  } & Paging,
): Promise<{ rows: ConversionRecord[]; total: number }> {
  const where = and(
    filter.itemId === undefined ? undefined : eq(unitConversion.itemId, filter.itemId),
    statusWhere(unitConversion.active, filter.status),
    filter.bothUnitsActive ? and(eq(fromUnit.active, true), eq(toUnit.active, true)) : undefined,
    filter.search.trim() === ''
      ? undefined
      : or(contains(fromUnit.code, filter.search), contains(toUnit.code, filter.search)),
  );
  const rows = await conversionFrom(tx)
    .where(where)
    .orderBy(asc(sql`lower(${fromUnit.code})`), asc(sql`lower(${toUnit.code})`))
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  const total = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(unitConversion)
    .innerJoin(
      fromUnit,
      and(
        eq(fromUnit.tenantId, unitConversion.tenantId),
        eq(fromUnit.id, unitConversion.fromUnitId),
      ),
    )
    .innerJoin(
      toUnit,
      and(eq(toUnit.tenantId, unitConversion.tenantId), eq(toUnit.id, unitConversion.toUnitId)),
    )
    .where(where);
  return { rows, total: total[0]?.total ?? 0 };
}

export async function countActiveConversionsUsing(
  tx: AppDatabase,
  unitId: string,
): Promise<number> {
  const rows = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(unitConversion)
    .where(
      and(
        eq(unitConversion.active, true),
        or(eq(unitConversion.fromUnitId, unitId), eq(unitConversion.toUnitId, unitId)),
      ),
    );
  return rows[0]?.total ?? 0;
}

export async function sampleActiveConversionsUsing(
  tx: AppDatabase,
  unitId: string,
  limit: number,
): Promise<{ id: string; label: string }[]> {
  const rows = await conversionFrom(tx)
    .where(
      and(
        eq(unitConversion.active, true),
        or(eq(unitConversion.fromUnitId, unitId), eq(unitConversion.toUnitId, unitId)),
      ),
    )
    .orderBy(asc(unitConversion.itemId))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    label: `Conversion ${row.fromCode} to ${row.toCode} for item ${row.itemId}`,
  }));
}
