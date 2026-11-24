import { financialYearListSchema, type FinancialYear } from '@loomtiq/contracts';
import { z } from 'zod';

const answerSchema = z.object({ data: financialYearListSchema });

/**
 * `GET /auth/financial-years`, newest first. Loaded on demand: full zod stays
 * off the sign-in path. A 404 means the API does not serve the years yet and reads as none,
 * so the chip stays hidden. Any other refusal throws, and the caller hides the chip too.
 */
export async function readFinancialYears(fetchFn: typeof fetch = fetch): Promise<FinancialYear[]> {
  const response = await fetchFn('/auth/financial-years', { credentials: 'same-origin' });
  if (response.status === 404) {
    return [];
  }
  if (!response.ok) {
    throw new Error(`GET /auth/financial-years answered ${String(response.status)}`);
  }
  return answerSchema.parse(await response.json()).data;
}
