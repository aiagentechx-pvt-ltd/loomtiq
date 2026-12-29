import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { inspection, inspectionUnit } from './schema';

export type NewInspection = Omit<
  typeof inspection.$inferInsert,
  'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy' | 'version' | 'tenantId' | 'id' | 'state'
> & { id: string };

/** The standard, method and parameters an inspection keeps from its start (ADR-0026 D4). */
export type StandardOfInspection = Pick<
  NewInspection,
  | 'standardCode'
  | 'standardVersion'
  | 'packVersion'
  | 'methodKey'
  | 'methodVersion'
  | 'minimumUnits'
  | 'paramsSnapshot'
>;

export type NewInspectionUnit = Pick<
  typeof inspectionUnit.$inferInsert,
  'id' | 'stockKeyId' | 'label' | 'quantityValue' | 'quantityUnit' | 'position'
>;

/** The inspection and every unit in one multi-row insert each; the stamp sets tenant, audit columns and version 1. */
export async function insertInspection(
  tx: AppDatabase,
  stamp: WriteStamp,
  { inspection: header, units }: { inspection: NewInspection; units: readonly NewInspectionUnit[] },
): Promise<void> {
  await tx.insert(inspection).values({ ...header, state: 'open', ...stampInsert(stamp) });
  await tx.insert(inspectionUnit).values(
    units.map((unit) => ({
      ...unit,
      inspectionId: header.id,
      requestId: header.requestId,
      branchId: header.branchId,
      state: 'open',
      ...stampInsert(stamp),
    })),
  );
}

export async function findInspectionOfRequest(
  tx: AppDatabase,
  requestId: string,
): Promise<{ id: string } | null> {
  const [found] = await tx
    .select({ id: inspection.id })
    .from(inspection)
    .where(eq(inspection.requestId, requestId))
    .limit(1);
  return found ?? null;
}
