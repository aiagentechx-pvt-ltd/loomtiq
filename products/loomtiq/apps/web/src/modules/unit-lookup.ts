import { z } from 'zod';
import {
  unitLookupSchema,
  type UnitLookup,
  type UnitLookupQuery,
  type UnitOption,
} from '@loomtiq/contracts';
import { usePagedLoad } from '@loomtiq/ui/form';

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

/** Every active unit of the catalogue, of all its pages, by name. */
export async function readAllUnits() {
  const rows: UnitOption[] = [];
  let page = 1;
  let hasMore = true;
  while (hasMore) {
    const units = await readUnitPage({ page });
    rows.push(...units.rows);
    // An empty page ends the read, also when units were closed meanwhile and the total is not reached.
    hasMore = units.rows.length > 0 && rows.length < units.total;
    page += 1;
  }
  rows.sort((first, second) => first.name.localeCompare(second.name));
  return { rows, nextPageToken: null };
}

/** The unit catalogue for a screen, with `retry` after a failed read. */
export function useUnitCatalogue() {
  return usePagedLoad(readAllUnits);
}
