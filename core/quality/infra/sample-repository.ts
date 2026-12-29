import type { SampleOrigin } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { inspectionSampleUnit } from './schema';

/** A unit that joins the sample, and why. */
export interface JoiningUnit {
  readonly inspectionUnitId: string;
  readonly origin: SampleOrigin;
  readonly lotCode: string | null;
}

/** The inspection the units belong to, the branch that owns it, and the units. */
export interface UnitsToJoin {
  readonly inspectionId: string;
  readonly branchId: string;
  readonly units: readonly JoiningUnit[];
}

/** One multi-row insert; the stamp sets tenant, audit columns and version 1. */
export async function insertJoiningUnits(
  tx: AppDatabase,
  stamp: WriteStamp,
  { inspectionId, branchId, units }: UnitsToJoin,
): Promise<void> {
  if (units.length === 0) {
    return;
  }
  await tx.insert(inspectionSampleUnit).values(
    units.map((unit) => ({
      ...unit,
      inspectionId,
      branchId,
      entry: 'joined' as const,
      ...stampInsert(stamp),
    })),
  );
}
