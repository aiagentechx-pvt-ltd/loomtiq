import { permissionKey } from '@loomtiq/auth';
import {
  commitItemImportSchema,
  itemImportCommitResultSchema,
  itemImportCommitUploadSchema,
  itemImportErrors,
  type CommitItemImportInput,
  type CreateItemInput,
  type ItemImportCommitResult,
} from '@loomtiq/contracts';
import {
  executeCommand,
  isUniqueViolationOn,
  type AuditedRow,
  type CommandDefinition,
} from '@loomtiq/write';
import { itemSave } from '../domain/permissions';
import { ITEM_CODE_INDEX } from '../infra/schema';
import {
  assertCorporate,
  assertGranted,
  parseQuery,
  writeCaller,
  type ItemAdminDeps,
  type MasterDataWriteDeps,
} from './deps';
import { insertItemWithValues, newItemAudit } from './item';
import { itemImportHeaders } from './item-import-columns';
import {
  parseItemImport,
  rowAttributes,
  type ItemImportUpload,
  type ParsedItemRow,
} from './item-import-parse';
import { addStoredRefusals, type UnitsByCode } from './item-import-preview';
import { ItemImportRefusal } from './item-import-refusal';

const SAVE = permissionKey(itemSave);

export type ItemImportWriter = MasterDataWriteDeps &
  Pick<ItemAdminDeps, 'definitions' | 'unitsByCodes'>;

/** Creates every item of the file, or none. */
export async function commitItemImport(
  writer: ItemImportWriter,
  upload: ItemImportUpload,
): Promise<ItemImportCommitResult> {
  assertCorporate(writer.auth, SAVE);
  assertGranted(writer.granted, SAVE);
  const { commandId } = parseQuery(itemImportCommitUploadSchema, upload.payload);
  const parsedRows = await parseItemImport(writer.definitions, upload);
  if (parsedRows.some(({ row }) => row === null)) {
    // No command can carry these rows. Every other refusal waits for the receipt: a retry of a
    // saved file must get its stored result, even when the pack has changed since.
    assertNoneRefused(parsedRows);
  }
  const command = commitItemImportCommand(writer, parsedRows);
  const body = { commandId, rows: parsedRows.map(({ row }) => row) };
  const caller = await writeCaller(writer);
  const run = () => executeCommand(caller, command, body);
  try {
    return (await run())['data'];
  } catch (error) {
    if (isUniqueViolationOn(error, ITEM_CODE_INDEX)) {
      // Another save took a code after this one's check. The second run sees it and names the rows.
      return (await run())['data'];
    }
    throw error;
  }
}

/** `parsedRows` are the rows of the body with their cells, so that a refusal can name the row. */
function commitItemImportCommand(
  writer: ItemImportWriter,
  parsedRows: readonly ParsedItemRow[],
): CommandDefinition<CommitItemImportInput, ItemImportCommitResult> {
  return {
    module: 'master-data',
    name: 'item-import',
    permission: { kind: 'catalogue', key: SAVE },
    schema: commitItemImportSchema,
    commandId: (input) => input.commandId,
    resultSchema: itemImportCommitResultSchema,
    handle: async ({ tx, input, stamp }) => {
      const { rows, units } = await addStoredRefusals(tx, writer.unitsByCodes, parsedRows);
      assertNoneRefused(rows);
      const items: ItemImportCommitResult['items'] = [];
      const auditedRows: AuditedRow[] = [];
      // One at a time on purpose: each item gets the checks and listeners of `createItem` (#1468).
      for (const parsedRow of rows) {
        const newItem = newItemOf(writer, parsedRow, units);
        const saved = await insertItemWithValues(tx, { deps: writer, input: newItem, stamp });
        items.push({ id: saved.id, code: saved.code });
        auditedRows.push(newItemAudit(newItem, saved));
      }
      return { result: { commandId: input.commandId, items }, auditedRows };
    },
  };
}

function assertNoneRefused(rows: readonly ParsedItemRow[]): void {
  const refused = rows.filter((row) => row.refusals.length > 0);
  if (refused.length > 0) {
    throw new ItemImportRefusal(
      itemImportErrors.rowsRefused,
      refused.map(({ rowNumber, refusals }) => ({
        field: `rows.${rowNumber}`,
        message: refusals.map(({ column, message }) => `${column}: ${message}`).join(' '),
      })),
    );
  }
}

function newItemOf(
  { definitions }: ItemImportWriter,
  { rowNumber, row, cells }: ParsedItemRow,
  units: UnitsByCode,
): CreateItemInput {
  const unit = units.get(cells[itemImportHeaders.baseUnit] ?? '');
  if (!row || !unit) {
    throw new Error(`Row ${rowNumber} passed the checks without its unit or its values.`);
  }
  return {
    code: row.code,
    name: row.name,
    baseUnitId: unit.id,
    baseDecimals: row.baseDecimals,
    roundMode: row.roundMode,
    itemClass: row.itemClass,
    attributes: rowAttributes(cells, definitions),
  };
}
