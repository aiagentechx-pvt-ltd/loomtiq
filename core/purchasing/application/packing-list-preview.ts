import {
  packingListErrors,
  packingListPreviewSchema,
  packingListTemplateBooleanWords,
  type PackingListMapping,
  type PackingListPreview,
  type PackingListRow,
} from '@loomtiq/contracts';
import type { MappedRow, RawTable } from '@loomtiq/migration';
import { deriveCommandId } from '@loomtiq/write';
import { findLiveReceiptBySupplierDocument } from '../infra/expected-receipt-repository';
import { sumReceivedByOrderLine } from '../infra/goods-receipt-repository';
import { pageOpenLines, sumDeclaredByOrderLine } from '../infra/open-line-queries';
import { matchPackageRow, type MatchableOpenLine } from './packing-list-matching';
import {
  checkPackingListPackageRows,
  packageCheckUnitCodes,
  packingListPreviewLines,
  packingListYesNoTranslations,
  type PackingListDeclaredPackage,
} from './packing-list-package-rows';
import { documentFromPreamble, parseAndMap } from './packing-list-parse';
import { openOf } from './read-purchase-order';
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
  supplierId: string,
  branchId: string,
): Promise<MatchableOpenLine[]> {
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
      const declared = await sumDeclaredByOrderLine(tx, lineIds);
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

function recordDocument(
  documents: Set<string>,
  document: string | null | undefined,
  issues: PackingListIssue[],
): void {
  if (!document) {
    issues.push({
      code: packingListErrors.documentMissing.code,
      field: 'supplierDocumentNumber',
      message: packingListErrors.documentMissing.message,
      value: null,
    });
    return;
  }
  documents.add(document);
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
  units: Awaited<ReturnType<PurchasingReadCaller['ports']['lookupUnits']>>;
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
  units: Awaited<ReturnType<PurchasingReadCaller['ports']['lookupUnits']>>;
  itemsByCode: Awaited<ReturnType<PurchasingReadCaller['ports']['lookupItemsByCode']>>;
  documents: Set<string>;
}): PackingListRow {
  const { mappedRow, table, mapping, headerDocument, openLines, units, itemsByCode, documents } =
    args;
  const issues = mappingIssues(mappedRow, table, mapping);
  recordDocument(
    documents,
    mappedRow.values['supplierDocumentNumber']?.trim() || headerDocument,
    issues,
  );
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

function withDocumentConflict(rows: readonly PackingListRow[]): PackingListRow[] {
  return rows.map((row) => ({
    ...row,
    purchaseOrderLineId: null,
    quantity: null,
    unitDecimals: null,
    outcome: 'refused' as const,
    issues: [
      ...row.issues,
      {
        code: packingListErrors.documentsDiffer.code,
        field: 'supplierDocumentNumber',
        message: packingListErrors.documentsDiffer.message,
        value: null,
      },
    ],
  }));
}

function commandIdOf(supplierId: string, document: string, replaces: string | null): string {
  return deriveCommandId(
    supplierId,
    replaces === null
      ? `supplier_document:${document}`
      : `supplier_document:${document}:replaces:${replaces}`,
  );
}

async function liveReceiptOf(
  caller: PurchasingReadCaller,
  supplierId: string,
  document: string | null,
): Promise<PackingListPreview['liveReceipt']> {
  if (document === null) return null;
  const live = await readInScope(caller, (tx) =>
    findLiveReceiptBySupplierDocument(tx, supplierId, document),
  );
  if (live === null) return null;
  return {
    id: live.id,
    number: live.number,
    status: live.status as 'draft' | 'submitted' | 'voided',
  };
}

function incompleteMappingPreview(parsed: {
  table: RawTable;
  mapping: PackingListMapping;
  suggestedMapping: PackingListMapping;
  missingField: string;
}): PackingListPreview {
  const issue = {
    code: packingListErrors.mappingIncomplete.code,
    field: parsed.missingField,
    message: packingListErrors.mappingIncomplete.message,
    value: null,
  };
  const rows = parsed.table.rows.map((row) => ({
    rowNumber: row.rowNumber,
    packageNumber: null,
    purchaseOrderNumber: null,
    purchaseOrderLineNumber: null,
    itemCode: null,
    purchaseOrderLineId: null,
    quantity: null,
    unitDecimals: null,
    outcome: 'refused' as const,
    issues: [issue],
  }));
  return packingListPreviewSchema.parse({
    supplierDocumentNumber: documentFromPreamble(parsed.table.preamble),
    commandId: null,
    liveReceipt: null,
    headers: parsed.table.headers,
    mapping: parsed.mapping,
    suggestedMapping: parsed.suggestedMapping,
    rows,
    readyCount: 0,
    refusedCount: rows.length,
    lines: [],
  });
}

function matchMappedRows(args: {
  mapped: readonly MappedRow[];
  table: RawTable;
  mapping: PackingListMapping;
  headerDocument: string | null;
  openLines: readonly MatchableOpenLine[];
  units: Awaited<ReturnType<PurchasingReadCaller['ports']['lookupUnits']>>;
  itemsByCode: Awaited<ReturnType<PurchasingReadCaller['ports']['lookupItemsByCode']>>;
}): { rows: PackingListRow[]; supplierDocumentNumber: string | null } {
  const documents = new Set<string>();
  const built = args.mapped.map((mappedRow) =>
    buildRow({
      mappedRow,
      table: args.table,
      mapping: args.mapping,
      headerDocument: args.headerDocument,
      openLines: args.openLines,
      units: args.units,
      itemsByCode: args.itemsByCode,
      documents,
    }),
  );
  if (documents.size > 1) {
    return { rows: withDocumentConflict(built), supplierDocumentNumber: null };
  }
  return {
    rows: built,
    supplierDocumentNumber: documents.size === 1 ? ([...documents][0] ?? null) : null,
  };
}

/**
 * Preview plus the declared packages for ready rows. Commit saves those packages so attributes are
 * not parsed a second time.
 */
export async function previewPackingListForCommit(
  caller: PurchasingReadCaller,
  input: { readonly payload: unknown; readonly fileBytes: Uint8Array },
): Promise<{
  preview: PackingListPreview;
  readyPackages: ReadonlyMap<number, PackingListDeclaredPackage>;
}> {
  const parsed = await parseAndMap(caller, input);
  if (parsed.status === 'mapping_incomplete') {
    return { preview: incompleteMappingPreview(parsed), readyPackages: new Map() };
  }
  const { request, table, mapping, mapped, branchId } = parsed;
  const openLines = await loadOpenLines(caller, request.supplierId, branchId);
  const itemCodes = [
    ...new Set(mapped.map((row) => row.values['itemCode']).filter((c): c is string => !!c)),
  ];
  const unitCodes = [
    ...new Set(mapped.map((row) => row.values['unit']).filter((c): c is string => !!c)),
  ];
  const itemsByCode = await readInScope(caller, (tx) =>
    caller.ports.lookupItemsByCode(tx, itemCodes),
  );
  const packageUnits = packageCheckUnitCodes(mapped, caller.ports.packageTypes());
  const units = await readInScope(caller, (tx) =>
    caller.ports.lookupUnits(tx, [...new Set([...unitCodes, ...packageUnits])]),
  );
  const matched = matchMappedRows({
    mapped,
    table,
    mapping,
    headerDocument: documentFromPreamble(table.preamble),
    openLines,
    units,
    itemsByCode,
  });
  const checked = checkPackingListPackageRows({
    rows: matched.rows,
    mapped,
    table,
    mapping,
    fileSpec: { dateFormat: request.dateFormat, decimalSeparator: request.decimalSeparator },
    booleanTranslations: englishYesNoTranslations,
    openLines,
    ports: caller.ports,
    units,
  });
  const document = matched.supplierDocumentNumber;
  return {
    preview: packingListPreviewSchema.parse(
      previewResultOf({
        request,
        table,
        mapping,
        rows: checked.rows,
        readyBeforeChecks: matched.rows.filter((row) => row.outcome === 'ready'),
        openLines,
        supplierDocumentNumber: document,
        liveReceipt: await liveReceiptOf(caller, request.supplierId, document),
      }),
    ),
    readyPackages: checked.readyPackages,
  };
}

/** Preview of an uploaded packing list: every row is matched or refused; nothing is written. */
export async function previewPackingList(
  caller: PurchasingReadCaller,
  input: { readonly payload: unknown; readonly fileBytes: Uint8Array },
): Promise<PackingListPreview> {
  return (await previewPackingListForCommit(caller, input)).preview;
}

const englishYesNoTranslations = packingListYesNoTranslations(packingListTemplateBooleanWords);

function previewResultOf(args: {
  request: { supplierId: string; replaces: string | null };
  table: RawTable;
  mapping: PackingListMapping;
  rows: PackingListRow[];
  readyBeforeChecks: PackingListRow[];
  openLines: readonly MatchableOpenLine[];
  supplierDocumentNumber: string | null;
  liveReceipt: PackingListPreview['liveReceipt'];
}): PackingListPreview {
  const readyRows = args.rows.filter((row) => row.outcome === 'ready');
  return {
    supplierDocumentNumber: args.supplierDocumentNumber,
    commandId:
      args.supplierDocumentNumber === null
        ? null
        : commandIdOf(args.request.supplierId, args.supplierDocumentNumber, args.request.replaces),
    liveReceipt: args.liveReceipt,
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
