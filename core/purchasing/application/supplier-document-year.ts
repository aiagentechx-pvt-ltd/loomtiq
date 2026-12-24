import type { AppDatabase } from '@loomtiq/db';
import { PeriodError, resolvePeriod } from '@loomtiq/periods';

const CALENDAR_YEAR_LENGTH = 4;

/** The year a supplier document belongs to: suppliers start their numbers again each financial year. */
export interface SupplierDocumentYear {
  /** The year a new receipt stores: the financial year's label, or the calendar year without one. */
  readonly storedYear: string;
  /** What a stored receipt of the same document may carry: it can be older than the financial year's setup. */
  readonly matchingYears: readonly string[];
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
  documentDate: string,
): Promise<SupplierDocumentYear> {
  const calendarYear = documentDate.slice(0, CALENDAR_YEAR_LENGTH);
  const financialYear = await financialYearOf(tx, companyId, documentDate);
  if (financialYear === null) {
    return { storedYear: calendarYear, matchingYears: [calendarYear] };
  }
  return { storedYear: financialYear, matchingYears: [financialYear, calendarYear] };
}
