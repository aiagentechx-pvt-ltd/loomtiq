import {
  scanQuerySchema,
  scanResultSchema,
  type ScanReference,
  type ScanResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { parseGs1, type Gs1Elements, type Gs1Problem } from '../domain';
import {
  findLotsByCode,
  findLotsOfItems,
  findPlacesByPath,
  findUnitsByCode,
  findUnitsBySscc,
  findVariantsByGtin,
  type ScannedLotRow,
  type ScannedUnitRow,
  type ScannedVariantRow,
} from '../infra/scan-queries';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';

const YEAR_LENGTH = 4;
const GS1_GTIN_LENGTH = 14;
/** Lengths master data stores a GTIN in: GTIN-13, GTIN-12 and GTIN-8 (the 14-digit form is kept whole). */
const SHORTER_GTIN_LENGTHS = [13, 12, 8];

/**
 * A GS1 (01) value is always 14 digits, left-padded with zeros. The stored GTIN may be the
 * 14-digit value or its 13-, 12- or 8-digit tail, when every digit dropped is a zero.
 */
function gtinCandidates(gtin: string): string[] {
  const tails = SHORTER_GTIN_LENGTHS.map((length) => ({
    kept: gtin.slice(GS1_GTIN_LENGTH - length),
    dropped: gtin.slice(0, GS1_GTIN_LENGTH - length),
  }));
  return [gtin, ...tails.filter(({ dropped }) => /^0+$/.test(dropped)).map(({ kept }) => kept)];
}

function variantReference(row: ScannedVariantRow): ScanReference {
  return {
    kind: 'variant',
    item: { id: row.itemId, code: row.itemCode, name: row.itemName },
    variantId: row.variantId,
    gtin: row.gtin,
  };
}

function lotReference(row: ScannedLotRow): ScanReference {
  return {
    kind: 'lot',
    lotId: row.lotId,
    item: { id: row.itemId, code: row.itemCode, name: row.itemName },
    code: row.code,
    originLotCode: row.originLotCode,
  };
}

function unitReference(row: ScannedUnitRow): ScanReference {
  return {
    kind: 'handling_unit',
    handlingUnitId: row.handlingUnitId,
    code: row.code,
    typeKey: row.typeKey,
  };
}

function isProblem(read: Gs1Elements | Gs1Problem): read is Gs1Problem {
  return 'problem' in read;
}

function refuseGs1(problem: Gs1Problem): WriteError {
  const named = problem.identifier === '' ? 'the scan' : `identifier ${problem.identifier}`;
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [
      { field: 'scanned', message: `GS1 ${problem.problem} at ${named}: "${problem.value}"` },
    ],
  });
}

/**
 * GS1 labels name a variant by GTIN, a lot of that variant's item by batch, and a unit by SSCC.
 * A batch with no matching GTIN finds no lot: the same batch code can exist on many items. The
 * serial number is skipped until there is a serial table.
 */
async function referencesOfGs1(
  tx: AppDatabase,
  gs1: Gs1Elements,
  branchIds: readonly string[],
): Promise<ScanReference[]> {
  const { gtin, batch, sscc } = gs1;
  const variantRows = gtin === null ? [] : await findVariantsByGtin(tx, gtinCandidates(gtin));
  const itemIds = [...new Set(variantRows.map((row) => row.itemId))];
  const lots =
    batch === null || itemIds.length === 0
      ? []
      : await findLotsOfItems(tx, { itemIds, code: batch });
  const units = sscc === null ? [] : await findUnitsBySscc(tx, { sscc, branchIds });
  return [
    ...variantRows.map(variantReference),
    ...lots.map(lotReference),
    ...units.map(unitReference),
  ];
}

/** Any scanned string as a unit code, a lot code or a place path, ignoring case. */
async function referencesOfCode(
  tx: AppDatabase,
  scanned: string,
  branchIds: readonly string[],
): Promise<ScanReference[]> {
  const [units, lots, places] = await Promise.all([
    findUnitsByCode(tx, { scanned, branchIds }),
    findLotsByCode(tx, scanned),
    findPlacesByPath(tx, scanned),
  ]);
  return [
    ...units.map(unitReference),
    ...lots.map(lotReference),
    ...places.map((row) => ({
      kind: 'location' as const,
      locationId: row.locationId,
      path: row.path,
    })),
  ];
}

/**
 * What a scanned string refers to: GS1 first, otherwise a unit code, lot code or place path.
 * Lots and variants are tenant-wide; units and places are the caller's branches only. A scan
 * with no match has no references. At most three lookup statements. The branch business date
 * gives the year that a two-digit GS1 expiry year is read against.
 */
export async function readScan(
  reader: InventoryReader,
  query: unknown,
  businessDate: string,
): Promise<ScanResult> {
  const { scanned } = parseQuery(scanQuerySchema, query);
  const read = parseGs1(scanned, Number(businessDate.slice(0, YEAR_LENGTH)));
  if (read !== null && isProblem(read)) {
    throw refuseGs1(read);
  }
  const { branchIds } = await reader.resolver.resolve(reader.auth);
  return readInScope(reader, async (tx) => {
    const references =
      read === null
        ? await referencesOfCode(tx, scanned, branchIds)
        : await referencesOfGs1(tx, read, branchIds);
    return scanResultSchema.parse({
      scanned,
      gs1Elements:
        read === null
          ? null
          : read.elements.map(({ identifier, value }) => ({
              applicationIdentifier: identifier,
              value,
            })),
      references,
    });
  });
}
