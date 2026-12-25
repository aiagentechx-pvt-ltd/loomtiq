import { z } from 'zod';
import {
  handlingUnitViewSchema,
  inventoryReadLimits,
  inventoryReadPaths,
  scanResultSchema,
  type HandlingUnitView,
  type LocationRow,
  type PickOrder,
  type StockLine,
} from '@loomtiq/contracts';
import { httpInventoryReadApi, listLocations } from '@loomtiq/inventory/ui';
import type { UnitReference } from '@loomtiq/shipping/ui';

const envelopeSchema = z.object({ ['data']: z.unknown() });
const DISPATCH_PLACE_TYPES = 'storage,staging';
const AVAILABLE_STATUS = 'available';

async function readData<Data>(path: string, schema: z.ZodType<Data>): Promise<Data> {
  const response = await fetch(path, { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error(`GET ${path} answered ${String(response.status)}`);
  }
  return schema.parse(envelopeSchema.parse(await response.json()).data);
}

/** The storage and staging places of the branch, every page. */
export async function loadDispatchPlaces(): Promise<LocationRow[]> {
  const places: LocationRow[] = [];
  let pageToken: string | undefined;
  do {
    const page = await listLocations(fetch, {
      type: DISPATCH_PLACE_TYPES,
      pageSize: inventoryReadLimits.pageSizeMax,
      pageToken,
    });
    places.push(...page.rows);
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken !== undefined);
  return places;
}

/** The available stock lines of one place, every page. */
export async function loadAvailableStock(placeId: string): Promise<StockLine[]> {
  const api = httpInventoryReadApi();
  const lines: StockLine[] = [];
  let pageToken: string | undefined;
  do {
    const page = await api.stock({
      locationId: placeId,
      status: AVAILABLE_STATUS,
      pageSize: inventoryReadLimits.pageSizeMax,
      pageToken,
    });
    lines.push(...page.rows);
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken !== undefined);
  return lines;
}

/** The stock of one item at one place, in the order to pick it. */
export function loadPickOrder(itemId: string, placeId: string): Promise<PickOrder> {
  return httpInventoryReadApi().pickOrder({ itemId, placeId });
}

/** The handling unit a scanned text names, or null when it names none. */
export async function findHandlingUnit(scanned: string): Promise<UnitReference | null> {
  const query = new URLSearchParams({ scanned });
  const result = await readData(`${inventoryReadPaths.scan}?${query.toString()}`, scanResultSchema);
  for (const reference of result.references) {
    if (reference.kind === 'handling_unit') {
      return { handlingUnitId: reference.handlingUnitId, code: reference.code };
    }
  }
  return null;
}

export function loadHandlingUnit(unitId: string): Promise<HandlingUnitView> {
  const path = inventoryReadPaths.handlingUnit.replace(
    '{handlingUnitId}',
    encodeURIComponent(unitId),
  );
  return readData(path, handlingUnitViewSchema);
}
