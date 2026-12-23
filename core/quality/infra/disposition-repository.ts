import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { findStockKeysOfRequest, type RequestStockKey } from './request-stock-key-repository';
import { dispositionLine } from './result-schema';
import { disposition, inspectionRequest } from './schema';

const RELEASE_ACTION = 'release';
const PARTIAL_RELEASE_ACTION = 'partial_release';

export interface RequestToDecide {
  readonly id: string;
  readonly branchId: string;
  readonly version: number;
  readonly state: string;
  readonly stockKeyId: string | null;
  readonly lotCode: string;
  readonly lotValue: string;
  readonly lotUnit: string;
  readonly sourceModule: string | null;
  readonly sourceType: string | null;
  readonly sourceId: string | null;
  /** The request's stock key rows, empty when it is not made of handling units. */
  readonly stockKeys: readonly RequestStockKey[];
}

export type NewDisposition = Omit<
  typeof disposition.$inferInsert,
  'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy' | 'version' | 'tenantId' | 'id'
> & { id: string };

/** The request must belong to the branch deciding it; the scope alone lets a user see several. */
export async function findRequestToDecide(
  tx: AppDatabase,
  request: { requestId: string; branchId: string },
): Promise<RequestToDecide | null> {
  const rows = await tx
    .select({
      id: inspectionRequest.id,
      branchId: inspectionRequest.branchId,
      version: inspectionRequest.version,
      state: inspectionRequest.state,
      stockKeyId: inspectionRequest.stockKeyId,
      lotCode: inspectionRequest.lotCode,
      lotValue: inspectionRequest.lotValue,
      lotUnit: inspectionRequest.lotUnit,
      sourceModule: inspectionRequest.sourceModule,
      sourceType: inspectionRequest.sourceType,
      sourceId: inspectionRequest.sourceId,
    })
    .from(inspectionRequest)
    .where(
      and(
        eq(inspectionRequest.id, request.requestId),
        eq(inspectionRequest.branchId, request.branchId),
      ),
    )
    .limit(1)
    .for('update');
  const found = rows[0];
  if (!found) {
    return null;
  }
  return { ...found, stockKeys: await findStockKeysOfRequest(tx, found.id) };
}

export async function insertDisposition(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: NewDisposition,
): Promise<void> {
  await tx.insert(disposition).values({ ...input, ...stampInsert(stamp) });
}

/** What a decision does with one stock key, with the key's own stored quantity. */
export interface NewDispositionLine {
  readonly stockKeyId: string;
  readonly handlingUnitCode: string;
  readonly action: string;
  readonly quantityValue: string;
  readonly quantityUnit: string;
}

/** One multi-row insert for every stock key of the decision, however many there are. */
export async function insertDispositionLines(
  tx: AppDatabase,
  stamp: WriteStamp,
  input: { dispositionId: string; branchId: string; lines: readonly NewDispositionLine[] },
): Promise<void> {
  if (input.lines.length === 0) {
    return;
  }
  const { dispositionId, branchId } = input;
  await tx
    .insert(dispositionLine)
    .values(
      input.lines.map((line) => ({ ...line, dispositionId, branchId, ...stampInsert(stamp) })),
    );
}

/**
 * The stock keys, of those asked, that a release or partial release of this disposition releases:
 * one statement for the disposition's release lines, matched to the keys asked here without regard
 * to letter case, because a stored id may be in either case. The keys come back as asked. A missing
 * disposition, a reject or a key on a line that is not released gives none.
 */
export async function findReleasedStockKeyIds(
  tx: AppDatabase,
  wanted: { dispositionId: string; branchId: string; stockKeyIds: readonly string[] },
): Promise<string[]> {
  if (wanted.stockKeyIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({ stockKeyId: dispositionLine.stockKeyId })
    .from(dispositionLine)
    .innerJoin(
      disposition,
      and(
        eq(disposition.tenantId, dispositionLine.tenantId),
        eq(disposition.id, dispositionLine.dispositionId),
      ),
    )
    .where(
      and(
        eq(disposition.id, wanted.dispositionId),
        eq(disposition.branchId, wanted.branchId),
        inArray(disposition.action, [RELEASE_ACTION, PARTIAL_RELEASE_ACTION]),
        eq(dispositionLine.action, RELEASE_ACTION),
      ),
    );
  const released = new Set(rows.map((row) => row.stockKeyId.toLowerCase()));
  return wanted.stockKeyIds.filter((stockKeyId) => released.has(stockKeyId.toLowerCase()));
}

/** The stamp carries the new version. False when the stored version moved on. */
export async function markRequestDecided(
  tx: AppDatabase,
  request: { id: string; version: number },
  stamp: WriteStamp,
): Promise<boolean> {
  const changed = await tx
    .update(inspectionRequest)
    .set({ state: 'decided', ...stampUpdate(stamp) })
    .where(
      and(eq(inspectionRequest.id, request.id), eq(inspectionRequest.version, request.version)),
    )
    .returning({ id: inspectionRequest.id });
  return changed.length === 1;
}
