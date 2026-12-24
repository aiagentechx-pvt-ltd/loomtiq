import type { AppDatabase } from '@loomtiq/db';
import { PeriodError, resolvePeriod } from '@loomtiq/periods';
import {
  findAwaitedReceiptOfAnyYear,
  findLiveReceiptBySupplierDocument,
  type ExpectedReceiptSummary,
  type SupplierDocumentKey,
} from '../infra/expected-receipt-repository';

const CALENDAR_YEAR_LENGTH = 4;

/** The year a supplier document belongs to: suppliers start their numbers again each financial year. */
export interface SupplierDocumentYear {
  /** The year a new receipt stores: the financial year's label, or the calendar year without one. */
  readonly storedYear: string;
  /** What a stored receipt of the same document may carry: it can be older than the financial year's setup. */
  readonly matchingYears: readonly string[];
}

/** What decides the year of a supplier document. */
export interface SupplierDocumentDates {
  /** The document's own date, or null when it gives none: then the arrival date decides. */
  readonly documentDate: string | null;
  readonly expectedArrivalDate: string;
}

/** The label of the company's financial year on this date, or null when it keeps none for it. */
async function financialYearOf(
  tx: AppDatabase,
  companyId: string,
  documentDate: string,
): Promise<string | null> {
  try {
    return (await resolvePeriod(tx, companyId, documentDate)).fiscalYearLabel;
  } catch (error) {
    if (error instanceof PeriodError && error.code === 'no_period') return null;
    throw error;
  }
}

export async function supplierDocumentYearOf(
  tx: AppDatabase,
  companyId: string,
  dates: SupplierDocumentDates,
): Promise<SupplierDocumentYear> {
  const documentDate = dates.documentDate ?? dates.expectedArrivalDate;
  const calendarYear = documentDate.slice(0, CALENDAR_YEAR_LENGTH);
  const financialYear = await financialYearOf(tx, companyId, documentDate);
  if (financialYear === null) {
    return { storedYear: calendarYear, matchingYears: [calendarYear] };
  }
  return { storedYear: financialYear, matchingYears: [financialYear, calendarYear] };
}

/**
 * The live receipt that already carries the document. A document without a date of its own also meets
 * a receipt of any year whose goods are still to come: a delivery that slips into the next year looks
 * just like a number that started again, and a second receipt for the same goods is the worse mistake.
 */
export async function findLiveReceiptOfDocument(
  tx: AppDatabase,
  document: SupplierDocumentKey,
  dates: SupplierDocumentDates,
): Promise<ExpectedReceiptSummary | null> {
  const ofItsYear = await findLiveReceiptBySupplierDocument(tx, document);
  if (ofItsYear !== null || dates.documentDate !== null) return ofItsYear;
  return findAwaitedReceiptOfAnyYear(tx, document);
}
