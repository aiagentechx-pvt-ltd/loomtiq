import { recipeErrors, type RecipeVersionStatusResult } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import {
  lockVersion,
  setVersionStatus,
  type RecipeVersionRow,
  type VersionStatus,
} from '../infra/recipe-repository';
import { auditedUpdate } from './audited-row';
import { NO_BRANCH } from './recipe-audit';
import { ProductionRefusal, versionConflict, type ProductionError } from './refusal';

/** What publishing and retiring a version both ask for. */
export interface VersionToChange {
  readonly commandId: string;
  readonly recipeVersionId: string;
  readonly expectedVersion: number;
}

/** The refusal for a version that was saved since it was read. Only its author's name is stored: when somebody else changed it last, the refusal has their id. */
export const changedSinceRefusal = (current: RecipeVersionRow) =>
  versionConflict({
    ...current,
    updatedByName:
      current.updatedBy === current.createdBy ? current.createdByName : current.updatedBy,
  });

/** The version, held until commit, in the status the step starts from and as the person read it. */
export async function takeVersionIn(
  tx: AppDatabase,
  { recipeVersionId, expectedVersion }: VersionToChange,
  start: { readonly status: VersionStatus; readonly refusal: ProductionError },
): Promise<RecipeVersionRow> {
  const current = await lockVersion(tx, recipeVersionId);
  if (current === null) {
    throw new ProductionRefusal(recipeErrors.versionNotFound, 'recipeVersionId', recipeVersionId);
  }
  if (current.status !== start.status) {
    throw new ProductionRefusal(start.refusal, 'recipeVersionId', current.status);
  }
  if (current.version !== expectedVersion) {
    throw changedSinceRefusal(current);
  }
  return current;
}

/** Moves a version the caller holds to its next status, with the audit row of that. */
export async function moveVersion(
  { tx, stamp, commandId }: { tx: AppDatabase; stamp: WriteStamp; commandId: string },
  current: RecipeVersionRow,
  status: VersionStatus,
): Promise<{ result: RecipeVersionStatusResult; auditedRows: AuditedRow[] }> {
  const { id } = current;
  const version = current.version + 1;
  await setVersionStatus(tx, { id, status, stamp: { ...stamp, version } });
  return {
    result: { commandId, recipeVersionId: id, status, version },
    auditedRows: [
      auditedUpdate(
        { ...NO_BRANCH, entity: 'recipe_version', entityId: id },
        { status: current.status },
        { status },
      ),
    ],
  };
}
