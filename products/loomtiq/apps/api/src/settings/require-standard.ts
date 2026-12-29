import type { InspectionStandard } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

/** The standard with this code, or not found: a tenant sets nothing for a standard the pack lacks. */
export function requireStandard<Entry extends { readonly standard: InspectionStandard }>(
  standards: readonly Entry[],
  standardCode: string,
): Entry {
  const chosen = standards.find(({ standard }) => standard.code === standardCode);
  if (!chosen) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return chosen;
}
