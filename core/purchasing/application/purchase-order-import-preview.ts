import {
  entryDecimalsErrors,
  inventoryCommandMessages,
  itemMasterMessages,
  masterPartyLimits,
  orderImportErrors,
  orderImportLimits,
  orderImportNoticeFields,
  orderImportTemplateHeaders,
  purchaseOrderImportPreviewSchema,
  purchasingCommandErrors,
  type OrderImportOrder,
  type OrderImportRow,
  type PurchaseOrderImportPreview,
} from '@loomtiq/contracts';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';
import type { MappedRow, RawTable } from '@loomtiq/migration';
import type { AppDatabase } from '@loomtiq/db';
import { findPurchaseOrdersBySourceExternalIds } from '../infra/purchase-order-repository';
import { PurchasingRefusal } from './errors';
import { headerInFile, isSameHeader } from './import-headers';
import { missingValuesOf } from './missing-values';
import { parsePurchaseOrderImport } from './purchase-order-import-parse';
import type { NamedRecord } from './ports';
import {
  readEntryUnitsForCaller,
  unitNotMappedMessage,
  type EntryLimitUnit,
  type ListedAndEntryUnits,
} from './quantity-decimals';
import { quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

type Issue = OrderImportRow['issues'][number];

const headerIssueFields = new Set(['supplierCode', 'orderDate', 'currency']);
const codeLookupChunkSize = masterPartyLimits.lookupIdsMax;

const issueOf = (args: {
  error: { code: string; message: string };
  field: string | null;
  value: string | null;
  detail?: string;
}): Issue => ({
  code: args.error.code,
  field: args.field,
  message: args.detail ?? args.error.message,
  value: args.value,
});

function cellText(table: RawTable, rowNumber: number, field: string): string | null {
  const templateHeader: string | undefined =
    orderImportTemplateHeaders[field as keyof typeof orderImportTemplateHeaders];
  if (templateHeader === undefined) return null;
  const header = headerInFile(table.headers, templateHeader);
  if (header === undefined) return null;
  const cell = table.rows.find((row) => row.rowNumber === rowNumber)?.cells[
    table.headers.indexOf(header)
  ];
  return cell === null || cell === undefined ? null : String(cell);
}

function resolveSupplier(
  code: string | undefined,
  suppliers: ReadonlyMap<string, NamedRecord>,
): { issues: Issue[]; supplier: NamedRecord | null } {
  if (code === undefined) return { issues: [], supplier: null };
  const found = suppliers.get(code.toLowerCase());
  if (found === undefined) {
    return {
      issues: [
        issueOf({ error: orderImportErrors.supplierUnknown, field: 'supplierCode', value: code }),
      ],
      supplier: null,
    };
  }
  if (!found.active) {
    return {
      issues: [
        issueOf({
          error: purchasingCommandErrors.supplierInactive,
          field: 'supplierCode',
          value: code,
        }),
      ],
      supplier: null,
    };
  }
  return { issues: [], supplier: found };
}

function resolveItem(code: string | undefined, items: ReadonlyMap<string, NamedRecord>): Issue[] {
  if (code === undefined) return [];
  const found = items.get(code.toLowerCase());
  if (found === undefined) {
    return [issueOf({ error: orderImportErrors.itemUnknown, field: 'itemCode', value: code })];
  }
  if (!found.active) {
    return [
      {
        code: 'invalid',
        field: 'itemCode',
        message: itemMasterMessages.itemInactive,
        value: code,
      },
    ];
  }
  return [];
}

function resolveUnitAndQuantity(args: {
  unitCode: string | undefined;
  quantityValue: string | undefined;
  quantityCellText: string | null;
  units: ReadonlyMap<string, EntryLimitUnit>;
}): { issues: Issue[]; unit: EntryLimitUnit | null } {
  const issues: Issue[] = [];
  let unit: EntryLimitUnit | null = null;
  if (args.unitCode !== undefined) {
    const found = args.units.get(args.unitCode);
    if (found?.active !== true) {
      issues.push(
        issueOf({
          error: purchasingCommandErrors.unitUnknown,
          field: 'unit',
          value: args.unitCode,
        }),
      );
    } else if (found.notMapped) {
      issues.push(
        issueOf({
          error: entryDecimalsErrors.unitNotMapped,
          field: 'unit',
          value: args.unitCode,
          detail: unitNotMappedMessage(args.unitCode),
        }),
      );
    } else {
      unit = found;
    }
  }
  if (args.quantityValue !== undefined && unit !== null) {
    const quantityIssueValue = args.quantityCellText ?? args.quantityValue;
    if (parseDecimal(args.quantityValue).decimalPlaces() > unit.decimals) {
      issues.push(
        issueOf({
          error: purchasingCommandErrors.tooManyDecimals,
          field: 'quantity',
          value: quantityIssueValue,
          detail: `${purchasingCommandErrors.tooManyDecimals.message} (${args.quantityValue}, at most ${unit.decimals} decimals)`,
        }),
      );
    } else if (compareDecimal(args.quantityValue, '0') <= 0) {
      issues.push({
        code: 'invalid',
        field: 'quantity',
        message: inventoryCommandMessages.quantityPositive,
        value: quantityIssueValue,
      });
    }
  }
  return { issues, unit };
}

function headerKey(values: Record<string, string>): string {
  return [
    (values['supplierCode'] ?? '').toLowerCase(),
    values['orderDate'] ?? '',
    (values['currency']?.trim() ?? '').toUpperCase(),
  ].join('\u0000');
}

function hasHeaderFieldIssue(issues: readonly Issue[]): boolean {
  return issues.some((issue) => issue.field !== null && headerIssueFields.has(issue.field));
}

function withHeaderDiffers<
  T extends { orderNumber: string | null; values: Record<string, string>; issues: Issue[] },
>(drafts: readonly T[]): T[] {
  const keysByOrder = new Map<string, Set<string>>();
  for (const draft of drafts) {
    if (draft.orderNumber === null || hasHeaderFieldIssue(draft.issues)) continue;
    const keys = keysByOrder.get(draft.orderNumber) ?? new Set<string>();
    keys.add(headerKey(draft.values));
    keysByOrder.set(draft.orderNumber, keys);
  }
  return drafts.map((draft) => {
    if (draft.orderNumber === null || hasHeaderFieldIssue(draft.issues)) return draft;
    const keys = keysByOrder.get(draft.orderNumber);
    if (keys === undefined || keys.size <= 1) return draft;
    return {
      ...draft,
      issues: [
        ...draft.issues,
        issueOf({ error: orderImportErrors.headerDiffers, field: null, value: null }),
      ],
    };
  });
}

function orderOutcomeOf(args: {
  existing: { id: string; number: string | null } | null;
  anyRefused: boolean;
}): OrderImportOrder['outcome'] {
  if (args.existing) return 'already_arrived';
  if (args.anyRefused) return 'refused';
  return 'new';
}

export interface OrderImportPreviewInput {
  readonly headers: readonly string[];
  readonly mapped: readonly MappedRow[];
  readonly table?: RawTable;
  readonly suppliers: readonly NamedRecord[];
  readonly items: readonly NamedRecord[];
  readonly units: ListedAndEntryUnits;
  readonly existingByExternalId: ReadonlyMap<
    string,
    { readonly id: string; readonly number: string | null }
  >;
}

function draftFromMapped(args: {
  mappedRow: MappedRow;
  table: RawTable | undefined;
  suppliers: ReadonlyMap<string, NamedRecord>;
  items: ReadonlyMap<string, NamedRecord>;
  units: ReadonlyMap<string, EntryLimitUnit>;
}) {
  const { mappedRow, table } = args;
  const quantityCell =
    table === undefined ? null : cellText(table, mappedRow.rowNumber, 'quantity');
  const fromMapping = mappedRow.issues.map((rowIssue) => ({
    code: rowIssue.code,
    field: rowIssue.field,
    message: rowIssue.message,
    value:
      rowIssue.field === 'quantity' && quantityCell !== null
        ? quantityCell
        : (mappedRow.values[rowIssue.field] ??
          (table === undefined ? null : cellText(table, mappedRow.rowNumber, rowIssue.field))),
  }));
  const supplier = resolveSupplier(mappedRow.values['supplierCode'], args.suppliers);
  const itemIssues = resolveItem(mappedRow.values['itemCode'], args.items);
  const unit = resolveUnitAndQuantity({
    unitCode: mappedRow.values['unit'],
    quantityValue: mappedRow.values['quantity'],
    quantityCellText: quantityCell,
    units: args.units,
  });
  return {
    rowNumber: mappedRow.rowNumber,
    orderNumber: mappedRow.values['orderNumber'] ?? null,
    values: mappedRow.values,
    issues: [...fromMapping, ...supplier.issues, ...itemIssues, ...unit.issues],
    supplier: supplier.supplier,
    unit: unit.unit,
  };
}

type Draft = ReturnType<typeof draftFromMapped>;

function rowsOf(drafts: readonly Draft[]): OrderImportRow[] {
  return drafts.map((draft) => {
    const quantityValue = draft.values['quantity'];
    const ready =
      draft.issues.length === 0 &&
      draft.orderNumber !== null &&
      quantityValue !== undefined &&
      draft.unit !== null;
    return {
      rowNumber: draft.rowNumber,
      orderNumber: draft.orderNumber,
      itemCode: draft.values['itemCode'] ?? null,
      quantity:
        ready && quantityValue && draft.unit ? quantityOf(quantityValue, draft.unit.code) : null,
      outcome: ready ? 'ready' : 'refused',
      issues: draft.issues,
    };
  });
}

function ordersOf(
  drafts: readonly Draft[],
  existingByExternalId: OrderImportPreviewInput['existingByExternalId'],
): OrderImportOrder[] {
  const orderNumbers = [
    ...new Set(drafts.map((d) => d.orderNumber).filter((n): n is string => n !== null)),
  ];
  return orderNumbers.map((orderNumber) => {
    const ofOrder = drafts.filter((d) => d.orderNumber === orderNumber);
    const first = ofOrder[0];
    const existing = existingByExternalId.get(orderNumber) ?? null;
    return {
      orderNumber,
      supplier:
        first?.supplier === null || first === undefined
          ? null
          : { id: first.supplier.id, code: first.supplier.code, name: first.supplier.name },
      orderDate: first?.values['orderDate'] ?? null,
      lineCount: ofOrder.length,
      outcome: orderOutcomeOf({
        existing,
        anyRefused: ofOrder.some((d) => d.issues.length > 0),
      }),
      existingOrder: existing,
    };
  });
}

/**
 * The units a row is checked with. An order that already arrived is not entered again, so the entry
 * limit does not refuse it: a file sent again after a connection was made still brings its new orders.
 */
function unitsForOrder(
  { units, existingByExternalId }: OrderImportPreviewInput,
  orderNumber: string | undefined,
): ReadonlyMap<string, EntryLimitUnit> {
  const hasArrived = orderNumber !== undefined && existingByExternalId.has(orderNumber);
  return hasArrived ? units.listedUnits : units.entryUnits;
}

/** What the import would leave empty. A price without a currency is not saved, so its row counts too. */
function missingOrderValues({
  mapped,
  headers,
}: OrderImportPreviewInput): PurchaseOrderImportPreview['missingValues'] {
  const fieldsInFile = orderImportNoticeFields.filter(
    (field) =>
      field !== 'currency' &&
      headerInFile(headers, orderImportTemplateHeaders[field]) !== undefined,
  );
  const pricedRows = mapped.filter(({ values }) => values['unitPrice'] !== undefined);
  return [...missingValuesOf(mapped, fieldsInFile), ...missingValuesOf(pricedRows, ['currency'])];
}

/** The headers no order field reads, so a misspelt one is seen before the import. */
function unusedOrderHeaders(headers: readonly string[]): string[] {
  const templateHeaders = Object.values(orderImportTemplateHeaders);
  return headers.filter((header) => !templateHeaders.some((known) => isSameHeader(header, known)));
}

/** Build the preview from already-parsed rows and lookups (unit-tested for header and code refusals). */
export function orderImportPreviewOf(input: OrderImportPreviewInput): PurchaseOrderImportPreview {
  const suppliers = new Map(input.suppliers.map((r) => [r.code.toLowerCase(), r]));
  const items = new Map(input.items.map((r) => [r.code.toLowerCase(), r]));
  const drafts = withHeaderDiffers(
    input.mapped.map((mappedRow) =>
      draftFromMapped({
        mappedRow,
        table: input.table,
        suppliers,
        items,
        units: unitsForOrder(input, mappedRow.values['orderNumber']),
      }),
    ),
  );
  const rows = rowsOf(drafts);
  const orders = ordersOf(drafts, input.existingByExternalId);
  const readyCount = rows.filter((row) => row.outcome === 'ready').length;
  return purchaseOrderImportPreviewSchema.parse({
    headers: [...input.headers],
    rows,
    missingValues: missingOrderValues(input),
    unusedHeaders: unusedOrderHeaders(input.headers),
    orders,
    readyCount,
    refusedCount: rows.length - readyCount,
    newOrderCount: orders.filter((o) => o.outcome === 'new').length,
    alreadyArrivedCount: orders.filter((o) => o.outcome === 'already_arrived').length,
  });
}

/** Look up codes in chunks of `masterPartyLimits.lookupIdsMax`; one query per chunk. */
export async function lookupNamedByCodesInChunks(
  lookup: (tx: AppDatabase, codes: readonly string[]) => Promise<readonly NamedRecord[]>,
  tx: AppDatabase,
  codes: readonly string[],
): Promise<NamedRecord[]> {
  if (codes.length === 0) return [];
  const found: NamedRecord[] = [];
  for (let start = 0; start < codes.length; start += codeLookupChunkSize) {
    const chunk = codes.slice(start, start + codeLookupChunkSize);
    found.push(...(await lookup(tx, chunk)));
  }
  return found;
}

/** Preview of an uploaded purchase-order file: rows and orders are resolved or refused; nothing is written. */
export async function previewPurchaseOrderImport(
  caller: PurchasingReadCaller,
  input: { readonly payload: unknown; readonly fileBytes: Uint8Array },
): Promise<PurchaseOrderImportPreview> {
  const { branchId, request, table, mapped } = await parsePurchaseOrderImport(caller, input);
  const codesOf = (field: string) => [
    ...new Set(mapped.map((row) => row.values[field]).filter((c): c is string => !!c)),
  ];
  const orderNumbers = codesOf('orderNumber');
  if (orderNumbers.length > orderImportLimits.ordersMax) {
    throw new PurchasingRefusal(orderImportErrors.tooManyOrders, [{ field: 'file' }]);
  }
  return readInScope(caller, async (tx) => {
    const [suppliers, items, units, arrived] = await Promise.all([
      lookupNamedByCodesInChunks(caller.ports.lookupSuppliersByCode, tx, codesOf('supplierCode')),
      lookupNamedByCodesInChunks(caller.ports.lookupItemsByCode, tx, codesOf('itemCode')),
      readEntryUnitsForCaller(caller, tx, { branchId, unitCodes: codesOf('unit') }),
      findPurchaseOrdersBySourceExternalIds(tx, {
        systemKey: request.sourceSystemKey,
        externalIds: orderNumbers,
      }),
    ]);
    return orderImportPreviewOf({
      headers: table.headers,
      mapped,
      table,
      suppliers,
      items,
      units,
      existingByExternalId: new Map(
        arrived.map((order) => [order.sourceExternalId, { id: order.id, number: order.number }]),
      ),
    });
  });
}
