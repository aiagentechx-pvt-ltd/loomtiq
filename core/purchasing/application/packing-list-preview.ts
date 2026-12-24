import {
  packingListErrors,
  packingListPreviewSchema,
  packingListTemplateBooleanWords,
  type PackingListMapping,
  type PackingListPreview,
  type PackingListRow,
} from '@loomtiq/contracts';
import type { ImportFileSpec, MappedRow, RawTable } from '@loomtiq/migration';
import { sumReceivedByOrderLine } from '../infra/goods-receipt-repository';
import { pageOpenLines, sumDeclaredByOrderLine } from '../infra/open-line-queries';
import {
  documentNumberOfRow,
  documentNumbersOf,
  readPackingListDocument,
  type PackingListDocument,
} from './packing-list-document';
import { matchPackageRow, type MatchableOpenLine } from './packing-list-matching';
import {
  checkPackingListPackageRows,
  packageCheckUnitCodes,
  packingListPreviewLines,
  packingListYesNoTranslations,
  type PackingListDeclaredPackage,
} from './packing-list-package-rows';
import { incompleteMappingResult } from './packing-list-incomplete-mapping';
import {
  documentDateFromPreamble,
  documentFromPreamble,
  parseAndMap,
  type HeaderDocumentDate,
} from './packing-list-parse';
import {
  readEntryUnitsForCaller,
  type EntryLimitUnit,
  type ListedAndEntryUnits,
} from './quantity-decimals';
import { openOf } from './read-purchase-order';
import { lookupNamedByCodesInChunks } from './purchase-order-import-preview';
import { named, quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

type PackingListIssue = PackingListRow['issues'][number];

const openLinePageSize = 500;

function lineNumberOf(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

async function loadOpenLines(
  caller: PurchasingReadCaller,
  search: {
    readonly supplierId: string;
    readonly branchId: string;
    /**
     * The live receipt of the file's document, imported or not. Left out of the declared total, so
     * the save answers with the stored result or "document in use", not "beyond tolerance".
     */
    readonly liveReceiptId: string | null;
  },
): Promise<MatchableOpenLine[]> {
  const { supplierId, branchId, liveReceiptId } = search;
  return readInScope(caller, async (tx) => {
    const lines: MatchableOpenLine[] = [];
    for (let afterId: string | undefined; ;) {
      const found = await pageOpenLines(tx, {
        branchId,
        supplierId,
        afterId,
        limit: openLinePageSize + 1,
      });
      const page = found.slice(0, openLinePageSize);
      if (page.length === 0) break;
      const lineIds = page.map((line) => line.id);
      const received = await sumReceivedByOrderLine(tx, lineIds);
      const declared = await sumDeclaredByOrderLine(tx, lineIds, liveReceiptId);
      const items = await caller.ports.lookupItems(
        tx,
        page.map((line) => line.itemId),
      );
      const units = await caller.ports.lookupUnits(tx, [
        ...new Set(page.map((line) => line.orderedUnit)),
      ]);
      for (const line of page) {
        const unit = units.get(line.orderedUnit);
        lines.push({
          purchaseOrderLineId: line.id,
          purchaseOrderNumber: line.orderNumber ?? '',
          lineNumber: line.lineNumber,
          itemCode: named(items, line.itemId).code,
          orderedUnit: line.orderedUnit,
          openQuantityValue: openOf(line.orderedValue, received.get(line.id) ?? '0'),
          alreadyDeclaredValue: declared.get(line.id) ?? '0',
          unitDecimals: unit?.active === true ? unit.decimals : 0,
          orderedUnitKnown: unit?.active === true,
        });
      }
      if (found.length <= openLinePageSize) break;
      afterId = page.at(-1)?.id;
    }
    return lines;
  });
}

function issueValue(args: {
  table: RawTable;
  mapping: PackingListMapping;
  rowNumber: number;
  field: string;
  parsed: string | undefined;
}): string | null {
  if (args.parsed !== undefined) return args.parsed;
  const header = args.mapping.fields[args.field as keyof PackingListMapping['fields']];
  if (header === undefined) return null;
  const cell = args.table.rows.find((row) => row.rowNumber === args.rowNumber)?.cells[
    args.table.headers.indexOf(header)
  ];
  return cell === null || cell === undefined ? null : String(cell);
}

function mappingIssues(
  mappedRow: MappedRow,
  table: RawTable,
  mapping: PackingListMapping,
): PackingListIssue[] {
  return mappedRow.issues.map((i) => ({
    code: i.code,
    field: i.field,
    message: i.message,
    value: issueValue({
      table,
      mapping,
      rowNumber: mappedRow.rowNumber,
      field: i.field,
      parsed: mappedRow.values[i.field],
    }),
  }));
}

function matchForRow(args: {
  mappedRow: MappedRow;
  openLines: readonly MatchableOpenLine[];
  units: ReadonlyMap<string, EntryLimitUnit>;
  itemsByCode: Awaited<ReturnType<PurchasingReadCaller['ports']['lookupItemsByCode']>>;
  issues: PackingListIssue[];
}) {
  const rawLine = args.mappedRow.values['purchaseOrderLineNumber'];
  const lineNumber = lineNumberOf(rawLine);
  if (rawLine !== undefined && rawLine.trim() !== '' && lineNumber === null) {
    args.issues.push({
      code: packingListErrors.lineNotOpen.code,
      field: 'purchaseOrderLineNumber',
      message: packingListErrors.lineNotOpen.message,
      value: rawLine,
    });
    return { purchaseOrderLineId: null, orderedUnit: null, unitDecimals: null, issues: [] };
  }
  return matchPackageRow({
    row: {
      purchaseOrderNumber: args.mappedRow.values['purchaseOrderNumber'] ?? null,
      purchaseOrderLineNumber: lineNumber,
      itemCode: args.mappedRow.values['itemCode'] ?? null,
      quantityValue: args.mappedRow.values['quantity'] ?? null,
      unit: args.mappedRow.values['unit'] ?? null,
    },
    openLines: args.openLines,
    units: args.units,
    itemsByCode: args.itemsByCode,
  });
}

function buildRow(args: {
  mappedRow: MappedRow;
  table: RawTable;
  mapping: PackingListMapping;
  headerDocument: string | null;
  openLines: readonly MatchableOpenLine[];
  units: ReadonlyMap<string, EntryLimitUnit>;
  itemsByCode: Awaited<ReturnType<PurchasingReadCaller['ports']['lookupItemsByCode']>>;
}): PackingListRow {
  const { mappedRow, table, mapping, headerDocument, openLines, units, itemsByCode } = args;
  const issues = mappingIssues(mappedRow, table, mapping);
  if (!documentNumberOfRow(mappedRow, headerDocument)) {
    issues.push({
      code: packingListErrors.documentMissing.code,
      field: 'supplierDocumentNumber',
      message: packingListErrors.documentMissing.message,
      value: null,
    });
  }
  const quantityValue = mappedRow.values['quantity'] ?? null;
  const match = matchForRow({ mappedRow, openLines, units, itemsByCode, issues });
  issues.push(...match.issues);
  const ready =
    issues.length === 0 &&
    match.purchaseOrderLineId !== null &&
    match.orderedUnit !== null &&
    quantityValue !== null;
  return {
    rowNumber: mappedRow.rowNumber,
    packageNumber: mappedRow.values['packageNumber'] ?? null,
    purchaseOrderNumber: mappedRow.values['purchaseOrderNumber'] ?? null,
    purchaseOrderLineNumber: lineNumberOf(mappedRow.values['purchaseOrderLineNumber']),
    itemCode: mappedRow.values['itemCode'] ?? null,
    purchaseOrderLineId: ready ? match.purchaseOrderLineId : null,
    quantity:
      ready && quantityValue && match.orderedUnit
        ? quantityOf(quantityValue, match.orderedUnit)
        : null,
    unitDecimals: ready ? match.unitDecimals : null,
    outcome: ready ? 'ready' : 'refused',
    issues,
  };
}

/** Refuses every row for a fault of the document itself. */
function refuseEveryRow(
  rows: readonly PackingListRow[],
  issue: PackingListIssue,
): PackingListRow[] {
  return rows.map((row) => ({
    ...row,
    purchaseOrderLineId: null,
    quantity: null,
    unitDecimals: null,
    outcome: 'refused' as const,
    issues: [...row.issues, issue],
  }));
}

/** The fault that stops the whole file, or null: more than one document, or a date nobody can read. */
function documentIssueOf(
  documentNumbers: readonly string[],
  headerDate: HeaderDocumentDate,
): PackingListIssue | null {
  if (documentNumbers.length > 1) {
    return { ...packingListErrors.documentsDiffer, field: 'supplierDocumentNumber', value: null };
  }
  if (headerDate.kind === 'unreadable') {
    return {
      ...packingListErrors.documentDateInvalid,
      field: 'supplierDocumentDate',
      value: headerDate.text,
    };
  }
  return null;
}

function matchMappedRows(args: {
  mapped: readonly MappedRow[];
  table: RawTable;
  mapping: PackingListMapping;
  headerDocument: string | null;
  documentIssue: PackingListIssue | null;
  openLines: readonly MatchableOpenLine[];
  units: ReadonlyMap<string, EntryLimitUnit>;
  itemsByCode: Awaited<ReturnType<PurchasingReadCaller['ports']['lookupItemsByCode']>>;
}): PackingListRow[] {
  const built = args.mapped.map((mappedRow) =>
    buildRow({
      mappedRow,
      table: args.table,
      mapping: args.mapping,
      headerDocument: args.headerDocument,
      openLines: args.openLines,
      units: args.units,
      itemsByCode: args.itemsByCode,
    }),
  );
  return args.documentIssue === null ? built : refuseEveryRow(built, args.documentIssue);
}

/** What the file says about its document: the numbers it names, its date, and what is wrong with them. */
function statedDocumentOf(table: RawTable, mapped: readonly MappedRow[], fileSpec: ImportFileSpec) {
  const headerDocument = documentFromPreamble(table.preamble);
  const documentNumbers = documentNumbersOf(mapped, headerDocument);
  const headerDate = documentDateFromPreamble(table.preamble, fileSpec);
  return {
    headerDocument,
    documentNumbers,
    documentDate: headerDate.kind === 'date' ? headerDate.date : null,
    documentIssue: documentIssueOf(documentNumbers, headerDate),
  };
}

/**
 * The items and units the rows name by code. Weights and attributes are not sent to the external
 * system, so their units are looked up without the entry limit.
 */
async function lookupItemsAndUnits(
  caller: PurchasingReadCaller,
  branchId: string,
  mapped: readonly MappedRow[],
) {
  const itemCodes = distinctValues(mapped, 'itemCode');
  const unitCodes = distinctValues(mapped, 'unit');
  const itemsByCode = await readInScope(caller, (tx) =>
    lookupNamedByCodesInChunks(caller.ports.lookupItemsByCode, tx, itemCodes),
  );
  const packageUnitCodes = packageCheckUnitCodes(mapped, caller.ports.packageTypes());
  return readInScope(caller, async (tx) => ({
    itemsByCode,
    ...(await readEntryUnitsForCaller(caller, tx, { branchId, unitCodes })),
    packageUnits: await caller.ports.lookupUnits(tx, packageUnitCodes),
  }));
}

/** A preview with what the commit needs beside it. */
interface PackingListForCommit {
  readonly preview: PackingListPreview;
  /** The voided receipt the commit replaces. */
  readonly replaces: string | null;
  /** The document's own date, when the file gives one. */
  readonly documentDate: string | null;
  readonly readyPackages: ReadonlyMap<number, PackingListDeclaredPackage>;
}

interface PackingListUpload {
  readonly payload: unknown;
  readonly fileBytes: Uint8Array;
}

/**
 * Preview plus the declared packages for ready rows. Commit saves those packages so attributes are
 * not parsed a second time. A document that already arrived is not entered again but answered with
 * the stored result, so its rows are checked against the unit list alone.
 */
export function previewPackingListForCommit(
  caller: PurchasingReadCaller,
  upload: PackingListUpload,
): Promise<PackingListForCommit> {
  return checkPackingList(caller, upload, 'listedUnits');
}

async function checkPackingList(
  caller: PurchasingReadCaller,
  upload: PackingListUpload,
  unitsOfArrivedDocument: keyof ListedAndEntryUnits,
): Promise<PackingListForCommit> {
  const parsed = await parseAndMap(caller, upload);
  if (parsed.status === 'mapping_incomplete') return incompleteMappingResult(parsed);
  const { request, table, mapping, mapped, branchId } = parsed;
  const supplierAtBranch = { supplierId: request.supplierId, branchId };
  const fileSpec = { dateFormat: request.dateFormat, decimalSeparator: request.decimalSeparator };
  const stated = statedDocumentOf(table, mapped, fileSpec);
  const document = await readPackingListDocument(caller, {
    ...supplierAtBranch,
    replaces: request.replaces,
    documentNumbers: stated.documentNumbers,
    dates: { documentDate: stated.documentDate, expectedArrivalDate: request.expectedArrivalDate },
  });
  const openLines = await loadOpenLines(caller, {
    ...supplierAtBranch,
    liveReceiptId: document.liveReceipt?.id ?? null,
  });
  const lookedUp = await lookupItemsAndUnits(caller, branchId, mapped);
  const unitsToCheck = document.liveReceipt === null ? 'entryUnits' : unitsOfArrivedDocument;
  const matched = matchMappedRows({
    mapped,
    table,
    mapping,
    headerDocument: stated.headerDocument,
    documentIssue: stated.documentIssue,
    openLines,
    units: lookedUp[unitsToCheck],
    itemsByCode: lookedUp.itemsByCode,
  });
  const checked = checkPackingListPackageRows({
    rows: matched,
    mapped,
    table,
    mapping,
    fileSpec,
    booleanTranslations: englishYesNoTranslations,
    openLines,
    ports: caller.ports,
    units: lookedUp.packageUnits,
  });
  return {
    preview: packingListPreviewSchema.parse(
      previewResultOf({
        document,
        table,
        mapping,
        rows: checked.rows,
        readyBeforeChecks: matched.filter((row) => row.outcome === 'ready'),
        openLines,
      }),
    ),
    replaces: document.replaces,
    documentDate: stated.documentDate,
    readyPackages: checked.readyPackages,
  };
}

/** The distinct non-blank values of one mapped field. */
function distinctValues(mapped: readonly MappedRow[], field: string): string[] {
  return [...new Set(mapped.map((row) => row.values[field]).filter((c): c is string => !!c))];
}

/**
 * Preview of an uploaded packing list: every row is matched or refused; nothing is written. The entry
 * limit also holds for a document that already arrived: the screen offers to replace its receipt only
 * when no row is refused, and the replacement is entered anew.
 */
export async function previewPackingList(
  caller: PurchasingReadCaller,
  upload: PackingListUpload,
): Promise<PackingListPreview> {
  return (await checkPackingList(caller, upload, 'entryUnits')).preview;
}

const englishYesNoTranslations = packingListYesNoTranslations(packingListTemplateBooleanWords);

function previewResultOf(args: {
  document: PackingListDocument;
  table: RawTable;
  mapping: PackingListMapping;
  rows: PackingListRow[];
  readyBeforeChecks: PackingListRow[];
  openLines: readonly MatchableOpenLine[];
}): PackingListPreview {
  const readyRows = args.rows.filter((row) => row.outcome === 'ready');
  return {
    supplierDocumentNumber: args.document.number,
    commandId: args.document.commandId,
    liveReceipt: args.document.liveReceipt,
    headers: args.table.headers,
    mapping: args.mapping,
    suggestedMapping: null,
    rows: args.rows,
    readyCount: readyRows.length,
    refusedCount: args.rows.length - readyRows.length,
    lines: packingListPreviewLines({
      readyRows: args.readyBeforeChecks,
      openLines: args.openLines,
    }),
  };
}
