import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { UnitLevel } from '@loomtiq/contracts';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { branch, company, costCentre, costCentreMapping, unit } from './schema';

export interface CostCentreRecord {
  id: string;
  code: string;
  description: string;
  active: boolean;
  mustBeChosenOn: string[];
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface MappingRecord {
  id: string;
  costCentreId: string;
  unitId: string;
  level: UnitLevel;
  unitCode: string;
  unitName: string;
  validFrom: string;
  validTo: string | null;
}

export async function findCostCentre(
  tx: AppDatabase,
  id: string,
): Promise<CostCentreRecord | null> {
  const rows = await tx.select().from(costCentre).where(eq(costCentre.id, id)).limit(1);
  const row = rows[0];
  return row ? toRecord(row) : null;
}

export async function findCostCentreByCode(
  tx: AppDatabase,
  code: string,
): Promise<CostCentreRecord | null> {
  const rows = await tx
    .select()
    .from(costCentre)
    .where(sql`lower(${costCentre.code}) = lower(${code})`)
    .limit(1);
  const row = rows[0];
  return row ? toRecord(row) : null;
}

export async function listCostCentres(tx: AppDatabase): Promise<CostCentreRecord[]> {
  const rows = await tx
    .select()
    .from(costCentre)
    .orderBy(asc(sql`lower(${costCentre.code})`));
  return rows.map(toRecord);
}

export async function insertCostCentre(
  tx: AppDatabase,
  input: {
    id: string;
    code: string;
    description: string;
    mustBeChosenOn: string[];
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(costCentre).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    code: input.code,
    description: input.description,
    active: true,
    mustBeChosenOn: input.mustBeChosenOn,
  });
}

export async function updateCostCentreDetails(
  tx: AppDatabase,
  current: { id: string; version: number },
  input: { description: string; active: boolean; mustBeChosenOn: string[] },
  stamp: WriteStamp,
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(costCentre)
    .set({
      description: input.description,
      active: input.active,
      mustBeChosenOn: input.mustBeChosenOn,
      updatedBy: stamp.actorId,
      updatedAt: stamp.at,
      version: sql`${costCentre.version} + 1`,
    })
    .where(and(eq(costCentre.id, current.id), eq(costCentre.version, current.version)))
    .returning({ id: costCentre.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

export async function insertMapping(
  tx: AppDatabase,
  input: {
    id: string;
    costCentreId: string;
    unitId: string;
    validFrom: string;
    validTo: string | null;
    stamp: WriteStamp;
  },
): Promise<void> {
  await tx.insert(costCentreMapping).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    costCentreId: input.costCentreId,
    unitId: input.unitId,
    validFrom: input.validFrom,
    validTo: input.validTo,
  });
}

export async function findMapping(
  tx: AppDatabase,
  costCentreId: string,
  id: string,
): Promise<{ id: string; unitId: string; validFrom: string; validTo: string | null } | null> {
  const rows = await tx
    .select({
      id: costCentreMapping.id,
      unitId: costCentreMapping.unitId,
      validFrom: costCentreMapping.validFrom,
      validTo: costCentreMapping.validTo,
    })
    .from(costCentreMapping)
    .where(and(eq(costCentreMapping.id, id), eq(costCentreMapping.costCentreId, costCentreId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function endMapping(
  tx: AppDatabase,
  id: string,
  validTo: string,
  stamp: WriteStamp,
): Promise<void> {
  await tx
    .update(costCentreMapping)
    .set({
      validTo,
      updatedBy: stamp.actorId,
      updatedAt: stamp.at,
      version: sql`${costCentreMapping.version} + 1`,
    })
    .where(eq(costCentreMapping.id, id));
}

/** Mappings for these cost centres with the unit's code and name (company and branch read their own rows). */
export async function listMappings(
  tx: AppDatabase,
  costCentreIds: readonly string[],
): Promise<MappingRecord[]> {
  if (costCentreIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({
      id: costCentreMapping.id,
      costCentreId: costCentreMapping.costCentreId,
      unitId: costCentreMapping.unitId,
      level: unit.level,
      unitCode: sql<string | null>`coalesce(${unit.code}, ${company.code}, ${branch.code})`,
      unitName: sql<string | null>`coalesce(${unit.name}, ${company.name}, ${branch.name})`,
      validFrom: costCentreMapping.validFrom,
      validTo: costCentreMapping.validTo,
    })
    .from(costCentreMapping)
    .innerJoin(unit, eq(unit.id, costCentreMapping.unitId))
    .leftJoin(company, eq(company.id, unit.id))
    .leftJoin(branch, eq(branch.id, unit.id))
    .where(inArray(costCentreMapping.costCentreId, [...costCentreIds]))
    .orderBy(asc(costCentreMapping.validFrom));
  return rows.map((row) => ({
    id: row.id,
    costCentreId: row.costCentreId,
    unitId: row.unitId,
    level: row.level as UnitLevel,
    unitCode: row.unitCode ?? '',
    unitName: row.unitName ?? '',
    validFrom: row.validFrom,
    validTo: row.validTo,
  }));
}

function toRecord(row: typeof costCentre.$inferSelect): CostCentreRecord {
  return {
    id: row.id,
    code: row.code,
    description: row.description,
    active: row.active,
    mustBeChosenOn: row.mustBeChosenOn,
    version: row.version,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}
