import { memoryPage } from '@loomtiq/ui/form';
import {
  inboundBoardQuerySchema,
  inventoryCommandErrors,
  purchaseOrderListQuerySchema,
  type InboundBoardPage,
  type InboundBoardQuery,
  type GatePassSheet,
  type InboundBoardRow,
  type InboundSummary,
  type IssueGatePassInput,
  type PackageLabels,
  type PurchaseOrderListQuery,
  type PurchaseOrderPage,
  type PurchaseOrderRow,
} from '@loomtiq/contracts';
import { sampleGatePassCode, sampleGatePassResult, sampleGatePassSheet } from './gate-pass-sample';
import { samplePackageLabels } from './package-labels-sample';
import type {
  GatePassApi,
  GatePassWriteResult,
  PackageLabelsApi,
  PurchaseOrderListApi,
  PurchasingReadApi,
} from './purchasing-read-api';
import {
  purchaseOrderSample,
  purchasingSample,
  purchasingSampleBusinessDate,
} from './purchasing-sample';

/** "Next 7 days" is the business date and the six days after it. */
const NEXT_DAYS_AFTER_TODAY = 6;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) {
    return 29;
  }
  return DAYS_IN_MONTH[month - 1] ?? 30;
}

/** Adds days to a YYYY-MM-DD string without reading the clock. */
function addDaysToDateText(dateText: string, dayCount: number): string {
  let year = Number(dateText.slice(0, 4));
  let month = Number(dateText.slice(5, 7));
  let day = Number(dateText.slice(8, 10)) + dayCount;
  while (day > daysInMonth(year, month)) {
    day -= daysInMonth(year, month);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  while (day < 1) {
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    day += daysInMonth(year, month);
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** A row with no arrival date is outside any date range that is asked for. */
function arrivesInRange(row: InboundBoardRow, query: InboundBoardQuery): boolean {
  if (query.arrivalFrom === undefined && query.arrivalTo === undefined) {
    return true;
  }
  const arrival = row.expectedArrivalDate;
  return (
    arrival !== null &&
    (query.arrivalFrom === undefined || arrival >= query.arrivalFrom) &&
    (query.arrivalTo === undefined || arrival <= query.arrivalTo)
  );
}

function matchesSearch(row: InboundBoardRow, search: string): boolean {
  const needle = search.toLowerCase();
  if (row.expectedReceiptNumber?.toLowerCase().includes(needle)) {
    return true;
  }
  if (row.supplierDocumentRef?.toLowerCase().includes(needle)) {
    return true;
  }
  return row.purchaseOrderNumbers.some((number) => number.toLowerCase().includes(needle));
}

function matchesWindow(
  row: InboundBoardRow,
  window: NonNullable<InboundBoardQuery['arrivalWindow']>,
  businessDate: string,
): boolean {
  const arrival = row.expectedArrivalDate;
  if (window === 'overdue') {
    return row.stage === 'expected' && arrival !== null && arrival < businessDate;
  }
  if (arrival === null) {
    return false;
  }
  if (window === 'today') {
    return arrival === businessDate;
  }
  const lastDay = addDaysToDateText(businessDate, NEXT_DAYS_AFTER_TODAY);
  return arrival >= businessDate && arrival <= lastDay;
}

function matches(row: InboundBoardRow, query: InboundBoardQuery, businessDate: string): boolean {
  if (query.supplierId !== undefined && row.supplier.id !== query.supplierId) {
    return false;
  }
  if (query.stages !== undefined && !query.stages.includes(row.stage)) {
    return false;
  }
  if (query.stage !== undefined && row.stage !== query.stage) {
    return false;
  }
  if (query.search !== undefined && !matchesSearch(row, query.search)) {
    return false;
  }
  if (query.arrivalWindow !== undefined) {
    return matchesWindow(row, query.arrivalWindow, businessDate);
  }
  return arrivesInRange(row, query);
}

const MILLISECONDS_PER_MINUTE = 60_000;

/** A draft goods receipt: unloading, or finished unloading and waiting for review. */
function isLiveDraft(row: InboundBoardRow): boolean {
  return row.stage === 'unloading' || row.stage === 'in_review';
}

/** Whole minutes, rounded down, that the unloading rows have been unloading on average; null with no clock. */
function averageUnloadingMinutes(
  rows: readonly InboundBoardRow[],
  now: Date | null,
): number | null {
  if (now === null) {
    return null;
  }
  const startedAt = rows.flatMap((row) =>
    row.stage === 'unloading' && row.receivingStartedAt !== null
      ? [Date.parse(row.receivingStartedAt)]
      : [],
  );
  if (startedAt.length === 0) {
    return null;
  }
  // A start after the clock counts as zero minutes for its own row; it never pulls the others down.
  const totalMilliseconds = startedAt.reduce(
    (total, start) => total + Math.max(0, now.getTime() - start),
    0,
  );
  return Math.floor(totalMilliseconds / startedAt.length / MILLISECONDS_PER_MINUTE);
}

/** Counts board rows the way the server does for the tile summary (PUR-T00c, INB-T6). */
function summaryOf(
  rows: readonly InboundBoardRow[],
  businessDate: string,
  now: Date | null,
): InboundSummary {
  let expectedToday = 0;
  let overdue = 0;
  let unloading = 0;
  let activeTotal = 0;
  let nextSevenDaysTotal = 0;
  for (const row of rows) {
    if (row.stage === 'unloading') {
      unloading += 1;
    }
    if (row.stage !== 'confirmed') {
      activeTotal += 1;
      if (matchesWindow(row, 'next_7_days', businessDate)) {
        nextSevenDaysTotal += 1;
      }
    }
    if (row.stage !== 'expected' || row.expectedArrivalDate === null) {
      continue;
    }
    if (row.expectedArrivalDate === businessDate) {
      expectedToday += 1;
    } else if (row.expectedArrivalDate < businessDate) {
      overdue += 1;
    }
  }
  const liveDrafts = rows.filter(isLiveDraft);
  return {
    businessDate,
    expectedToday,
    overdue,
    unloading,
    openGoodsReceipts: liveDrafts.length,
    openWithDiscrepancies: liveDrafts.filter((row) => row.discrepancyCount > 0).length,
    unloadingAverageMinutes: averageUnloadingMinutes(rows, now),
    activeTotal,
    nextSevenDaysTotal,
  };
}

function matchesPurchaseOrder(row: PurchaseOrderRow, query: PurchaseOrderListQuery): boolean {
  if (query.supplierId !== undefined && row.supplier.id !== query.supplierId) {
    return false;
  }
  if (query.status !== undefined && row.status !== query.status) {
    return false;
  }
  if (query.search === undefined) {
    return true;
  }
  const needle = query.search.toLowerCase();
  if (row.number?.toLowerCase().includes(needle)) {
    return true;
  }
  return row.source?.externalId.toLowerCase().includes(needle) ?? false;
}

/** Board plus a mutable order list for import commits that prepend created rows. */
export function readApiForBoard(
  boardRows: readonly InboundBoardRow[],
  orderRows: readonly PurchaseOrderRow[],
): MemoryPurchasingReadApi {
  return new MemoryPurchasingReadApi(boardRows, purchasingSampleBusinessDate, orderRows);
}

/** In-memory inbound rows for the screen tests and for building screens before the backend exists. */
export class MemoryPurchasingReadApi
  implements PurchasingReadApi, PackageLabelsApi, PurchaseOrderListApi, GatePassApi
{
  constructor(
    private readonly rows: readonly InboundBoardRow[] = purchasingSample,
    private readonly businessDate: string = purchasingSampleBusinessDate,
    private readonly orders: readonly PurchaseOrderRow[] = purchaseOrderSample,
    /** The host clock. Without one the unloading average is null, as on a server with no clock. */
    private readonly now: Date | null = null,
  ) {}

  async inboundBoard(query: InboundBoardQuery): Promise<InboundBoardPage> {
    const parsed = inboundBoardQuerySchema.parse(query);
    const found = this.rows.filter((row) => matches(row, parsed, this.businessDate));
    return memoryPage(found, parsed.pageToken, parsed.pageSize);
  }

  inboundSummary(): Promise<InboundSummary> {
    return Promise.resolve(summaryOf(this.rows, this.businessDate, this.now));
  }

  packageLabels(expectedReceiptId: string): Promise<PackageLabels | null> {
    const row = this.rows.find((entry) => entry.expectedReceiptId === expectedReceiptId);
    if (row === undefined) {
      return Promise.resolve(null);
    }
    return Promise.resolve(samplePackageLabels(row.expectedReceiptNumber));
  }

  async purchaseOrders(query: PurchaseOrderListQuery): Promise<PurchaseOrderPage> {
    const parsed = purchaseOrderListQuerySchema.parse(query);
    // The server refuses this filter until receipt progress is queryable (read-purchase-orders).
    if (parsed.receiptProgress !== undefined) {
      throw new Error(inventoryCommandErrors.notSupportedYet.message);
    }
    const found = this.orders.filter((row) => matchesPurchaseOrder(row, parsed));
    return memoryPage(found, parsed.pageToken, parsed.pageSize);
  }

  gatePassSheet(expectedReceiptId: string): Promise<GatePassSheet | null> {
    const row = this.rows.find((entry) => entry.expectedReceiptId === expectedReceiptId);
    if (row === undefined) {
      return Promise.resolve(null);
    }
    return Promise.resolve(
      sampleGatePassSheet(expectedReceiptId, { expectedReceiptNumber: row.expectedReceiptNumber }),
    );
  }

  async gatePassByCode(code: string): Promise<GatePassSheet | null> {
    if (code !== sampleGatePassCode) {
      return null;
    }
    const [expectedReceiptId] = this.rows.flatMap((entry) =>
      entry.expectedReceiptId === null ? [] : [entry.expectedReceiptId],
    );
    return expectedReceiptId === undefined ? null : this.gatePassSheet(expectedReceiptId);
  }

  issueGatePass(command: IssueGatePassInput): Promise<GatePassWriteResult> {
    return Promise.resolve({ ok: true, result: sampleGatePassResult(command.commandId) });
  }
}
