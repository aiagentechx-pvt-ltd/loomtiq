import {
  documentNumberErrors,
  itemMasterMessages,
  openStockCountCommandSchema,
  openStockCountResultSchema,
  stockCountErrors,
  stockCountLimits,
  type OpenStockCountCommand,
  type OpenStockCountResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { allocate, NumberingError } from '@loomtiq/numbering';
import {
  refuseUniqueViolation,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { stockCountSave } from '../domain/permissions';
import {
  isCountablePlaceType,
  expandCountScope,
  stockCountMaxLines,
  type CountScopePlace,
} from '../domain/stock-count-scope';
import { findItemCopies } from '../infra/item-copy-repository';
import {
  countStockToCount,
  findBranchPlaces,
  findFreezingCountsOnPlaces,
  findStockToCount,
  insertStockCount,
  lockBalancesForCount,
  lockPlacesForCount,
  STOCK_COUNT_NUMBER_INDEX,
  type NewStockCount,
  type NewStockCountLine,
  type NewStockCountPlace,
  type StockToCount,
} from '../infra/stock-count-repository';
import { assertBranchInScope } from './create-stock';
import { refuse, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

const STOCK_COUNT_NUMBER_TYPE = 'stock_count';
const COUNTING_STATE = 'counting';
const NO_NUMBER_SERIES = 'The company has no number series for this document type.';

export interface OpenStockCountFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

type Session = CommandSession<OpenStockCountCommand>;

function namedPlacesOf(
  locationIds: readonly string[],
  branchPlaces: readonly CountScopePlace[],
): CountScopePlace[] {
  const placesById = new Map(branchPlaces.map((place) => [place.id, place]));
  const namedPlaces: CountScopePlace[] = [];
  for (const locationId of locationIds) {
    const place = placesById.get(locationId);
    if (!place || !place.active || !isCountablePlaceType(place.locationType)) {
      refuseWith(stockCountErrors.placeNotCountable, 'locationIds', place?.code ?? locationId);
    }
    namedPlaces.push(place);
  }
  return namedPlaces;
}

async function assertItemsExist(tx: AppDatabase, itemIds: readonly string[]): Promise<void> {
  if (itemIds.length === 0) {
    return;
  }
  const copies = await findItemCopies(tx, itemIds);
  for (const itemId of itemIds) {
    if (!copies.has(itemId)) {
      refuse('itemIds', itemMasterMessages.itemNotFound, itemId);
    }
  }
}

function lineLimitOf(ports: InventoryPorts): number {
  return stockCountMaxLines(ports.stockCountRules?.().maxLines, stockCountLimits.linesCeiling);
}

function refuseIfTooLarge(lineCount: number, limit: number): void {
  if (lineCount > limit) {
    refuseWith(stockCountErrors.scopeTooLarge, 'locationIds', `${lineCount} ${limit}`);
  }
}

async function allocateNumber(tx: AppDatabase, companyId: string): Promise<string> {
  try {
    const { number } = await allocate(tx, {
      companyId,
      documentType: STOCK_COUNT_NUMBER_TYPE,
    });
    return number;
  } catch (error) {
    if (error instanceof NumberingError && error.code === 'series_not_found') {
      return refuse('number', NO_NUMBER_SERIES, STOCK_COUNT_NUMBER_TYPE);
    }
    throw error;
  }
}

function placesToInsert(
  scope: readonly CountScopePlace[],
  namedIds: ReadonlySet<string>,
): NewStockCountPlace[] {
  return scope.map((place) => ({
    locationId: place.id,
    named: namedIds.has(place.id),
  }));
}

function linesToInsert(stock: readonly StockToCount[]): NewStockCountLine[] {
  return stock.map((row, index) => ({
    id: uuidv7(),
    lineNo: index + 1,
    stockKeyId: row.stockKeyId,
    expectedBase: row.expectedBase,
  }));
}

function auditedRowOf(count: NewStockCount, placeCount: number, lineCount: number): AuditedRow[] {
  return [
    {
      entity: 'stock_count',
      entityId: count.id,
      action: 'insert',
      branchId: count.branchId,
      fields: [
        { field: 'number', after: count.number },
        { field: 'state', after: COUNTING_STATE },
        { field: 'blind', after: count.blind },
        { field: 'place_count', after: placeCount },
        { field: 'line_count', after: lineCount },
      ],
    },
  ];
}

async function snapshotStock(
  tx: AppDatabase,
  scope: { locationIds: readonly string[]; itemIds: readonly string[] },
  limit: number,
): Promise<StockToCount[]> {
  const stock = await findStockToCount(tx, scope);
  if (stock.length === 0) {
    refuseWith(stockCountErrors.scopeEmpty, 'locationIds', String(stock.length));
  }
  refuseIfTooLarge(stock.length, limit);
  return stock;
}

async function openCount(session: Session, factory: OpenStockCountFactoryInput) {
  const { input, tx, stamp, actor } = session;
  assertBranchInScope(session.scope, factory.branchId);
  const branchPlaces = await findBranchPlaces(tx, factory.branchId);
  const namedPlaces = namedPlacesOf(input.locationIds, branchPlaces);
  const scopePlaces = expandCountScope(namedPlaces, branchPlaces);
  await assertItemsExist(tx, input.itemIds);
  const locationIds = scopePlaces.map((place) => place.id);
  const scope = { locationIds, itemIds: input.itemIds };
  const limit = lineLimitOf(factory.ports);
  refuseIfTooLarge(await countStockToCount(tx, scope), limit);
  await lockPlacesForCount(tx, locationIds);
  const overlap = await findFreezingCountsOnPlaces(tx, locationIds);
  if (overlap) {
    refuseWith(
      stockCountErrors.scopeOverlap,
      'locationIds',
      `${overlap.number} ${overlap.placeCode}`,
    );
  }
  await lockBalancesForCount(tx, scope);
  const stock = await snapshotStock(tx, scope, limit);
  const companyId = await factory.ports.companyOfBranch(tx, factory.branchId);
  const number = await allocateNumber(tx, companyId);
  const count: NewStockCount = {
    id: uuidv7(),
    branchId: factory.branchId,
    number,
    blind: input.blind,
    openedOn: input.businessDate,
    frozenAt: stamp.at,
    openedByName: actor.label,
  };
  const places = placesToInsert(scopePlaces, new Set(input.locationIds));
  const lines = linesToInsert(stock);
  await refuseUniqueViolation(
    insertStockCount(tx, { stamp, count, places, itemIds: input.itemIds, lines }),
    {
      constraint: STOCK_COUNT_NUMBER_INDEX,
      refuse: () =>
        refuseWith(
          documentNumberErrors.numberTaken,
          'number',
          `${STOCK_COUNT_NUMBER_TYPE} ${number}`,
        ),
    },
  );
  return {
    result: {
      commandId: input.commandId,
      stockCountId: count.id,
      number,
      lineCount: lines.length,
    },
    auditedRows: auditedRowOf(count, places.length, lines.length),
  };
}

/** Opens a numbered stock count, freezes its places and records the expected on-hand of each key. */
export function openStockCountCommand(
  factory: OpenStockCountFactoryInput,
): CommandDefinition<OpenStockCountCommand, OpenStockCountResult> {
  return {
    module: 'inventory',
    name: 'open_stock_count',
    permission: { kind: 'catalogue', key: permissionKey(stockCountSave) },
    schema: openStockCountCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: openStockCountResultSchema,
    handle: async (session) => openCount(session, factory),
  };
}
