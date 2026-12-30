import { gatePassPaths, gatePassSheetSchema, type GatePassSheet } from '@loomtiq/contracts';
import { FieldApiError, FieldApiErrorKind, type FieldApi } from '@loomtiq/mobile-kit';

/** The sheet of the inbound pass a scanned code names; undefined when no pass has that code. */
export async function readPassSheet(
  api: FieldApi,
  passCode: string,
): Promise<GatePassSheet | undefined> {
  try {
    const path = `${gatePassPaths.lookup}?code=${encodeURIComponent(passCode)}`;
    return await api.read(path, gatePassSheetSchema);
  } catch (error) {
    const isUnknown = error instanceof FieldApiError && error.kind === FieldApiErrorKind.notFound;
    if (isUnknown) return undefined;
    throw error;
  }
}
