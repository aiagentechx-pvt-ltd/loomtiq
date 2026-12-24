import { z } from 'zod';
import { unitLookupSchema, type UnitLookup, type UnitLookupQuery } from '@loomtiq/contracts';

const UNIT_LOOKUP_PATH = '/master-data/reference/lookups/units';
/** The most units the lookup gives at once. */
const UNIT_LOOKUP_PAGE_SIZE = 100;

const unitLookupEnvelope = z.object({ ['data']: unitLookupSchema });

/** One page of the active units in the unit catalogue. */
export async function readUnitPage(
  query: Partial<Pick<UnitLookupQuery, 'dimension' | 'page'>>,
): Promise<UnitLookup> {
  const search = new URLSearchParams({
    ...(query.dimension ? { dimension: query.dimension } : {}),
    ...(query.page ? { page: String(query.page) } : {}),
    pageSize: String(UNIT_LOOKUP_PAGE_SIZE),
  });
  const response = await fetch(`${UNIT_LOOKUP_PATH}?${search.toString()}`, {
    credentials: 'same-origin',
  });
  if (!response.ok) {
    throw new Error(`GET ${UNIT_LOOKUP_PATH} answered ${String(response.status)}`);
  }
  return unitLookupEnvelope.parse(await response.json())['data'];
}
