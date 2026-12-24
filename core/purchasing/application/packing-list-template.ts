import {
  packingListFields,
  packingListTemplateHeaders,
  packingListTemplateQuerySchema,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import { writeXlsx } from '@loomtiq/migration';
import type { PackageType } from './ports';
import { readOpenOrderLines } from './read-open-order-lines';
import { named, parseQuery, readInScope, type PurchasingReadCaller } from './read-support';
import { assertOwnSupplier } from './supplier-party';

/** Excel's type for an .xlsx workbook. */
export const packingListTemplateContentType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const documentDateHeader = 'Document date';
const openLinePageSize = 500;
/** Neutral row fields; the document number sits in the header block (Q24). */
const packageRowFields = packingListFields.filter((f) => f !== 'supplierDocumentNumber');
/** starterCells lays these out in order; a contract change must update that row. */
const packageRowFieldCount = 11;
if (packageRowFields.length !== packageRowFieldCount) {
  throw new Error(
    `Packing list package row fields changed (${packageRowFields.length}); update starterCells.`,
  );
}

export interface PackingListTemplateLine {
  readonly purchaseOrderNumber: string;
  readonly lineNumber: number;
  readonly itemCode: string;
  readonly openQuantityValue: string;
  readonly unit: string;
  readonly unitDecimals: number;
}

export interface PackingListTemplateFile {
  readonly name: string;
  readonly contentType: string;
  readonly body: Uint8Array;
}

/** Column header #58's template writes for one pack attribute. */
export function packingListAttributeHeader(attribute: PackageType['attributes'][number]): string {
  return attribute.valueType === 'decimal' && attribute.unit !== null
    ? `${attribute.label} (${attribute.unit})`
    : attribute.label;
}

function attributeColumns(types: readonly PackageType[]): string[] {
  const headers: string[] = [];
  const seen = new Set<string>();
  for (const type of types) {
    for (const attribute of type.attributes) {
      if (seen.has(attribute.code)) continue;
      seen.add(attribute.code);
      headers.push(packingListAttributeHeader(attribute));
    }
  }
  return headers;
}

/** Cells in `packageRowFields` order, then empty attribute columns. */
function starterCells(line: PackingListTemplateLine, attributeCount: number): (string | null)[] {
  return [
    line.purchaseOrderNumber,
    String(line.lineNumber),
    line.itemCode,
    null,
    null,
    null,
    null,
    line.unit,
    null,
    null,
    null,
    ...Array<null>(attributeCount).fill(null),
  ];
}

/** Packages to fill and Open lines for reference. */
function packingListTemplateSheets(
  lines: readonly PackingListTemplateLine[],
  packageTypes: readonly PackageType[],
) {
  const headers = [
    ...packageRowFields.map((f) => packingListTemplateHeaders[f]),
    ...attributeColumns(packageTypes),
  ];
  const textHeaders: ReadonlySet<string> = new Set([
    packingListTemplateHeaders.quantity,
    packingListTemplateHeaders.netWeight,
    packingListTemplateHeaders.grossWeight,
  ]);
  return [
    {
      name: 'Packages',
      headerBlock: [
        [packingListTemplateHeaders.supplierDocumentNumber, null],
        [documentDateHeader, null],
      ] as const,
      headers,
      rows: lines.map((line) => starterCells(line, headers.length - packageRowFields.length)),
      textColumns: headers.flatMap((h, i) => (textHeaders.has(h) ? [i] : [])),
    },
    {
      name: 'Open lines',
      headers: [
        'Purchase order',
        'Order line',
        'Item code',
        'Open quantity',
        'Unit',
        'Allowed decimals',
      ],
      rows: lines.map((l) => [
        l.purchaseOrderNumber,
        String(l.lineNumber),
        l.itemCode,
        l.openQuantityValue,
        l.unit,
        String(l.unitDecimals),
      ]),
    },
  ];
}

/** The downloadable .xlsx; the name carries the supplier code only (rule 4). */
export async function buildPackingListTemplateFile(
  supplierCode: string,
  lines: readonly PackingListTemplateLine[],
  packageTypes: readonly PackageType[],
): Promise<PackingListTemplateFile> {
  return {
    name: `packing-list-${supplierCode}.xlsx`,
    contentType: packingListTemplateContentType,
    body: await writeXlsx(packingListTemplateSheets(lines, packageTypes)),
  };
}

/** One starter row per open line at the active branch, with the edition's package attribute columns. */
export async function readPackingListTemplate(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<PackingListTemplateFile> {
  const parsed = parseQuery(packingListTemplateQuerySchema, query);
  assertOwnSupplier(caller.partyId, parsed.supplierId);
  if (!caller.activeBranchId) {
    throw new AuthError(
      AuthErrorCode.outsideScope,
      'Choose a branch before you download a packing list template.',
    );
  }
  const lines: PackingListTemplateLine[] = [];
  for (let pageToken: string | undefined; ;) {
    const page = await readOpenOrderLines(caller, {
      supplierId: parsed.supplierId,
      pageSize: openLinePageSize,
      ...(pageToken !== undefined ? { pageToken } : {}),
    });
    for (const row of page.rows) {
      lines.push({
        purchaseOrderNumber: row.purchaseOrder.number,
        lineNumber: row.lineNumber,
        itemCode: row.item.code,
        openQuantityValue: row.openQuantity.value,
        unit: row.openQuantity.unit,
        unitDecimals: row.unitDecimals,
      });
    }
    if (page.nextPageToken === null) break;
    pageToken = page.nextPageToken;
  }
  const supplier = await readInScope(caller, async (tx) =>
    named(await caller.ports.lookupSuppliers(tx, [parsed.supplierId]), parsed.supplierId),
  );
  return buildPackingListTemplateFile(supplier.code, lines, caller.ports.packageTypes());
}
