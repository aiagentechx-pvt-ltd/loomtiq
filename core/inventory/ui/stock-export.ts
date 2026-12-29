import { inventoryReadLimits, type StockLine, type StockQuery } from '@loomtiq/contracts';
import { toCsv } from '@loomtiq/csv';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import type { StateLabels } from './state-chip';
import type { StockFilterValues } from './stock-filters';

type Messages = ReturnType<typeof useMessages>;

/** The most lines one export may write. */
export const stockExportLimit = 10_000;

const exportPageSize = inventoryReadLimits.pageSizeMax;

export type StockExportRead =
  { readonly kind: 'ready'; readonly lines: readonly StockLine[] } | { readonly kind: 'overLimit' };

/** The stock query for one export page: the current filters, at the largest page. */
export function stockExportQuery(
  filters: StockFilterValues,
  pageToken: string | undefined,
): StockQuery {
  const search = filters.search.trim();
  return {
    pageSize: exportPageSize,
    ...(search === '' ? {} : { search }),
    ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
    ...(filters.status === '' ? {} : { status: filters.status }),
    ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}

/** Every line that matches the filters, or a stop when there are more than the limit. */
export async function readStockForExport(
  api: Pick<InventoryReadApi, 'stock'>,
  filters: StockFilterValues,
): Promise<StockExportRead> {
  const lines: StockLine[] = [];
  let pageToken: string | undefined;
  for (;;) {
    const page = await api.stock(stockExportQuery(filters, pageToken));
    lines.push(...page.rows);
    if (lines.length > stockExportLimit) {
      return { kind: 'overLimit' };
    }
    if (page.nextPageToken === null) {
      return { kind: 'ready', lines };
    }
    if (lines.length === stockExportLimit) {
      return { kind: 'overLimit' };
    }
    pageToken = page.nextPageToken;
  }
}

const exportColumns = [
  'inventory.column.item',
  'inventory.stock.export.name',
  'inventory.stock.export.lot',
  'inventory.stock.export.handlingUnit',
  'inventory.column.variant',
  'inventory.column.onHand',
  'inventory.stock.export.unit',
  'inventory.column.location',
  'inventory.column.state',
  'inventory.stock.column.reserved',
  'inventory.stock.export.reservedUnit',
  'inventory.column.lastMovement',
] as const satisfies readonly MessageKey[];

function stateWords(line: StockLine, labels: StateLabels): string {
  return labels.get(line.stateKey)?.label ?? line.stateKey;
}

function exportRow(line: StockLine, labels: StateLabels): string[] {
  return [
    line.item.code,
    line.item.name,
    line.lot?.code ?? '',
    line.handlingUnit?.code ?? '',
    line.variant?.code ?? '',
    line.onHand.value,
    line.onHand.unit,
    line.location.code,
    stateWords(line, labels),
    line.reserved?.value ?? '',
    line.reserved?.unit ?? '',
    line.lastMovementAt,
  ];
}

/** The matching lines as a spreadsheet file. A name that starts with `=` stays text. */
export function stockExportCsv(
  t: Messages,
  lines: readonly StockLine[],
  labels: StateLabels,
): string {
  return toCsv(
    exportColumns.map((key) => t(key)),
    lines.map((line) => exportRow(line, labels)),
    { byteOrderMark: true },
  );
}
