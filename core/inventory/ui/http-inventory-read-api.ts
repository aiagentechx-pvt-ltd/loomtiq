import { z } from 'zod';
import {
  handlingUnitViewSchema,
  holdReasonListSchema,
  holdReasonPaths,
  inventoryReadPaths,
  ledgerPageSchema,
  locationListSchema,
  movementPageSchema,
  movementReadPaths,
  movementViewSchema,
  nearlyFullPlacesSchema,
  pickOrderSchema,
  placeRackSchema,
  placeRulePaths,
  putAwayQueuePageSchema,
  scanResultSchema,
  stockLineSchema,
  stockGroupPageSchema,
  stockPageSchema,
  stockStateLabelsSchema,
  stockSummarySchema,
  type LedgerQuery,
  type LocationList,
  type LocationListQuery,
  type MovementListQuery,
  type MovementQuery,
  type PickOrderQuery,
  type PutAwayQueueQuery,
  type ScanQuery,
  type StockGroupQuery,
  type StockQuery,
  type StockSummaryQuery,
} from '@loomtiq/contracts';
import type { InventoryReadApi } from './inventory-read-api';

const envelopeSchema = z.object({ ['data']: z.unknown() });

function withStockKey(path: string, stockKeyId: string): string {
  return path.replace('{stockKeyId}', encodeURIComponent(stockKeyId));
}

export function queryString(query: object): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(name, String(value));
    }
  }
  return params.toString();
}

export async function readData(response: Response): Promise<unknown> {
  return envelopeSchema.parse(await response.json()).data;
}

export function send(fetchImpl: typeof fetch, path: string) {
  return fetchImpl(path, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
  });
}

async function readMovement(fetchImpl: typeof fetch, movementId: string, query: MovementQuery) {
  const path = movementReadPaths.movement.replace('{movementId}', encodeURIComponent(movementId));
  const response = await send(fetchImpl, `${path}?${queryString(query)}`);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error('The movement could not be loaded.');
  }
  return movementViewSchema.parse(await readData(response));
}

async function readMovements(fetchImpl: typeof fetch, query: MovementListQuery) {
  const response = await send(fetchImpl, `${movementReadPaths.movements}?${queryString(query)}`);
  if (!response.ok) {
    throw new Error('The movements could not be loaded.');
  }
  return movementPageSchema.parse(await readData(response));
}

async function readPutAwayQueue(fetchImpl: typeof fetch, query: PutAwayQueueQuery) {
  const response = await send(
    fetchImpl,
    `${inventoryReadPaths.putAwayQueue}?${queryString(query)}`,
  );
  if (!response.ok) {
    throw new Error('The put-away queue could not be loaded.');
  }
  return putAwayQueuePageSchema.parse(await readData(response));
}

async function readHandlingUnit(fetchImpl: typeof fetch, handlingUnitId: string) {
  const path = inventoryReadPaths.handlingUnit.replace(
    '{handlingUnitId}',
    encodeURIComponent(handlingUnitId),
  );
  const response = await send(fetchImpl, path);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error('The handling unit could not be loaded.');
  }
  return handlingUnitViewSchema.parse(await readData(response));
}

async function readHoldReasons(fetchImpl: typeof fetch) {
  const response = await send(fetchImpl, holdReasonPaths.holdReasons);
  if (!response.ok) {
    throw new Error('The hold reasons could not be loaded.');
  }
  return holdReasonListSchema.parse(await readData(response));
}

async function readPickOrder(fetchImpl: typeof fetch, query: PickOrderQuery) {
  const response = await send(
    fetchImpl,
    `${inventoryReadPaths.stockPickOrder}?${queryString(query)}`,
  );
  if (!response.ok) {
    throw new Error('The pick order could not be loaded.');
  }
  return pickOrderSchema.parse(await readData(response));
}

async function readPlaceRack(fetchImpl: typeof fetch, locationId: string) {
  const path = inventoryReadPaths.placeRack.replace('{locationId}', encodeURIComponent(locationId));
  const response = await send(fetchImpl, path);
  if (!response.ok) {
    throw new Error('The rack could not be loaded.');
  }
  return placeRackSchema.parse(await readData(response));
}

async function readNearlyFullPlaces(fetchImpl: typeof fetch) {
  const response = await send(fetchImpl, placeRulePaths.nearlyFull);
  if (!response.ok) {
    throw new Error('The nearly full places could not be loaded.');
  }
  return nearlyFullPlacesSchema.parse(await readData(response));
}

async function readScan(fetchImpl: typeof fetch, query: ScanQuery) {
  const response = await send(fetchImpl, `${inventoryReadPaths.scan}?${queryString(query)}`);
  if (response.status === 400) {
    return null;
  }
  if (!response.ok) {
    throw new Error('The code could not be looked up.');
  }
  return scanResultSchema.parse(await readData(response));
}

async function readStockGroups(fetchImpl: typeof fetch, query: StockGroupQuery) {
  const response = await send(
    fetchImpl,
    `${inventoryReadPaths.stockGroups}?${queryString(query)}`,
  );
  if (!response.ok) {
    throw new Error('Stock groups could not be loaded.');
  }
  return stockGroupPageSchema.parse(await readData(response));
}

/** Browser client for the inventory read routes. The shell proxies `/v1` to the api. */
export function httpInventoryReadApi(fetchImpl: typeof fetch = fetch): InventoryReadApi {
  return {
    async stockStateLabels() {
      const response = await send(fetchImpl, inventoryReadPaths.stockStateLabels);
      if (!response.ok) {
        throw new Error('Stock state labels could not be loaded.');
      }
      return stockStateLabelsSchema.parse(await readData(response));
    },
    async stockSummary(query: StockSummaryQuery) {
      const response = await send(
        fetchImpl,
        `${inventoryReadPaths.stockSummary}?${queryString(query)}`,
      );
      if (!response.ok) {
        throw new Error('The stock summary could not be loaded.');
      }
      return stockSummarySchema.parse(await readData(response));
    },
    async stock(query: StockQuery) {
      const response = await send(fetchImpl, `${inventoryReadPaths.stock}?${queryString(query)}`);
      if (!response.ok) {
        throw new Error('Stock could not be loaded.');
      }
      return stockPageSchema.parse(await readData(response));
    },
    stockGroups: (query: StockGroupQuery) => readStockGroups(fetchImpl, query),
    async stockLine(stockKeyId: string) {
      const response = await send(
        fetchImpl,
        withStockKey(inventoryReadPaths.stockLine, stockKeyId),
      );
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The stock line could not be loaded.');
      }
      return stockLineSchema.parse(await readData(response));
    },
    handlingUnit: (handlingUnitId: string) => readHandlingUnit(fetchImpl, handlingUnitId),
    holdReasons: () => readHoldReasons(fetchImpl),
    pickOrder: (query: PickOrderQuery) => readPickOrder(fetchImpl, query),
    async ledger(query: LedgerQuery) {
      const response = await send(fetchImpl, `${inventoryReadPaths.ledger}?${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The ledger could not be loaded.');
      }
      return ledgerPageSchema.parse(await readData(response));
    },
    movement: (movementId: string, query: MovementQuery) =>
      readMovement(fetchImpl, movementId, query),
    movements: (query: MovementListQuery) => readMovements(fetchImpl, query),
    putAwayQueue: (query: PutAwayQueueQuery) => readPutAwayQueue(fetchImpl, query),
    placeRack: (locationId: string) => readPlaceRack(fetchImpl, locationId),
    nearlyFullPlaces: () => readNearlyFullPlaces(fetchImpl),
    scan: (scanned: string) => readScan(fetchImpl, { scanned }),
  };
}

/** One page of locations; `type` may join several types with commas. */
export async function listLocations(
  fetchImpl: typeof fetch = fetch,
  query: LocationListQuery = {},
): Promise<LocationList> {
  const response = await send(fetchImpl, `${inventoryReadPaths.locations}?${queryString(query)}`);
  if (!response.ok) {
    throw new Error('Locations could not be loaded.');
  }
  return locationListSchema.parse(await readData(response));
}
