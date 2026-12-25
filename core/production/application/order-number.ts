import type { AppDatabase } from '@loomtiq/db';
import { allocate, NumberingError } from '@loomtiq/numbering';
import { refuseField } from './refusal';

const PRODUCTION_ORDER_NUMBER_TYPE = 'production_order';

/** The next number of the company's own series. Take it last: other releases of the company wait for it until commit. */
export async function takeOrderNumber(tx: AppDatabase, companyId: string): Promise<string> {
  const documentType = PRODUCTION_ORDER_NUMBER_TYPE;
  try {
    const { number } = await allocate(tx, { companyId, documentType });
    return number;
  } catch (error) {
    if (error instanceof NumberingError && error.code === 'series_not_found') {
      return refuseField('number', 'The company has no number series for production orders.');
    }
    throw error;
  }
}
