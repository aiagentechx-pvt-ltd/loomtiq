import { permissionKey } from '@loomtiq/auth';
import {
  itemImportPreviewSchema,
  itemMasterMessages,
  type ItemImportPreview,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { itemSave } from '../domain/permissions';
import { findItemsByCodes } from '../infra/item-repository';
import {
  assertCorporate,
  assertGranted,
  readInTenant,
  type ItemAdminDeps,
  type MasterDataCaller,
} from './deps';
import type { ColumnFault } from './item-import-cells';
import { itemImportHeaders } from './item-import-columns';
import {
  parseItemImport,
  refusalsOf,
  type ItemImportUpload,
  type ParsedItemRow,
} from './item-import-parse';

const SAVE = permissionKey(itemSave);

export type ItemImporter = MasterDataCaller & Pick<ItemAdminDeps, 'definitions' | 'unitsByCodes'>;

type UnitsByCode = Awaited<ReturnType<ItemAdminDeps['unitsByCodes']>>;

/** Every row of the file as it would be saved or refused. Nothing is written. */
export async function previewItemImport(
  importer: ItemImporter,
  upload: ItemImportUpload,
): Promise<ItemImportPreview> {
  assertCorporate(importer.auth, SAVE);
  assertGranted(importer.granted, SAVE);
  const parsedRows = await parseItemImport(importer.definitions, upload);
  const rows = await readInTenant(importer, (tx) =>
    withStoredFaults(tx, importer.unitsByCodes, parsedRows),
  );
  const readyCount = rows.filter((row) => row.refusals.length === 0).length;
  return itemImportPreviewSchema.parse({
    rows: rows.map(({ rowNumber, cells, refusals }) => ({
      rowNumber,
      code: cells[itemImportHeaders.code] ?? null,
      name: cells[itemImportHeaders.name] ?? null,
      outcome: refusals.length === 0 ? 'ready' : 'refused',
      refusals,
    })),
    readyCount,
    refusedCount: rows.length - readyCount,
  });
}

/** Adds the faults that only the database shows, one query for all codes and one for all units. */
async function withStoredFaults(
  tx: AppDatabase,
  unitsByCodes: ItemAdminDeps['unitsByCodes'],
  rows: readonly ParsedItemRow[],
): Promise<ParsedItemRow[]> {
  const items = await findItemsByCodes(tx, valuesOf(rows, itemImportHeaders.code));
  const units = await unitsByCodes(tx, valuesOf(rows, itemImportHeaders.baseUnit));
  const takenCodes = new Set(items.map((item) => item.code.toLowerCase()));
  return rows.map((row) => ({
    ...row,
    refusals: [
      ...row.refusals,
      ...refusalsOf(row.fileTexts, [
        ...takenCodeFaults(row.cells, takenCodes),
        ...unitFaults(row.cells, units),
      ]),
    ],
  }));
}

function valuesOf(rows: readonly ParsedItemRow[], header: string): string[] {
  return [...new Set(rows.flatMap(({ cells }) => cells[header] ?? []))];
}

function takenCodeFaults(
  cells: ParsedItemRow['cells'],
  takenCodes: ReadonlySet<string>,
): ColumnFault[] {
  const code = cells[itemImportHeaders.code];
  return code !== undefined && takenCodes.has(code.toLowerCase())
    ? [
        {
          code: 'duplicate',
          field: itemImportHeaders.code,
          message: itemMasterMessages.itemCodeTaken,
        },
      ]
    : [];
}

function unitFaults(cells: ParsedItemRow['cells'], units: UnitsByCode): ColumnFault[] {
  const unitCode = cells[itemImportHeaders.baseUnit];
  if (unitCode === undefined) {
    return [];
  }
  const unit = units.get(unitCode);
  if (!unit) {
    return [
      {
        code: 'reference',
        field: itemImportHeaders.baseUnit,
        message: itemMasterMessages.unitNotFound,
      },
    ];
  }
  const decimals = Number(cells[itemImportHeaders.baseDecimals]);
  return decimals > unit.decimals
    ? [
        {
          code: 'invalid',
          field: itemImportHeaders.baseDecimals,
          message: `Unit "${unitCode}" takes at most ${unit.decimals} decimals.`,
        },
      ]
    : [];
}
