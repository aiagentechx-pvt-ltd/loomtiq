import {
  inventoryCommandErrors,
  itemMasterMessages,
  receiveResultSchema,
  stockStatuses,
  type ReceiveResult,
  type SourceDocument,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteStamp,
} from '@loomtiq/write';
import { z } from 'zod';
import { type BaseQuantity } from '../domain/base-quantity';
import type { MovementLineProblem } from '../domain/movement-type';
import type { StockKeyDimensions } from '../domain/stock-key';
import {
  findItemCopy,
  findItemVariantCopies,
  type ItemCopyRecord,
} from '../infra/item-copy-repository';
import { insertMovement, insertMovementLines } from '../infra/ledger-repository';
import { findLocation } from '../infra/location-repository';
import { increaseBalance } from '../infra/posting.sql-escape';
import {
  internStockKeysInOrder,
  requireInternedKeyId,
} from '../infra/stock-key-repository';
import { baseQuantityOf, refuse, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

const LOCATION_NOT_FOUND = 'The location was not found in this branch.';
const LOCATION_INACTIVE = 'The location is inactive. Choose an active one.';
const VARIANT_NOT_OF_ITEM = 'The variant does not belong to this item.';

export type StockStatus = (typeof stockStatuses)[number];

export function asStockStatus(status: string): StockStatus {
  return z.enum(stockStatuses).parse(status);
}

/** Inbound line after checks, before stock keys are interned. */
export interface InboundLineDraft {
  readonly quantity: { readonly value: string; readonly unit: string };
  readonly base: BaseQuantity;
  readonly fromDimensions: StockKeyDimensions;
  readonly toDimensions: StockKeyDimensions;
  readonly itemId: string;
  readonly variantId: string | null;
  readonly status: StockStatus;
  readonly statusReason: string | null;
}

export interface PreparedInboundLine extends InboundLineDraft {
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
}

export interface PostedInbound {
  readonly movementId: string;
  readonly lineIds: string[];
  readonly lines: ReceiveResult['lines'];
}

/** An active item copy, or a refusal naming the field. */
export async function loadActiveItemCopy(
  tx: AppDatabase,
  itemId: string,
  field: string,
): Promise<ItemCopyRecord> {
  const item = await findItemCopy(tx, itemId);
  if (!item) {
    return refuse(`${field}.itemId`, itemMasterMessages.itemNotFound, itemId);
  }
  if (!item.active) {
    return refuse(`${field}.itemId`, itemMasterMessages.itemInactive, itemId);
  }
  return item;
}

/** An active physical location on this branch, or a refusal. */
export async function loadBranchTargetLocation(
  tx: AppDatabase,
  lookup: { branchId: string; locationId: string },
) {
  const target = await findLocation(tx, lookup.locationId);
  if (!target || target.branchId !== lookup.branchId) {
    return refuse('toLocationId', LOCATION_NOT_FOUND, lookup.locationId);
  }
  if (!target.active) {
    return refuse('toLocationId', LOCATION_INACTIVE, lookup.locationId);
  }
  return target;
}

/** Turns a movement-line check failure into a write refusal on the named field. */
export function refuseMovementLineProblem(field: string, problem: MovementLineProblem): never {
  if (problem.problem === 'route_not_allowed') {
    return refuseWith(inventoryCommandErrors.routeNotAllowed, field, problem.value);
  }
  return refuse(field, problem.problem, problem.value);
}

/** Own-stock dimensions for a new inbound key (receipt or opening). */
function inboundOwnDimensions(input: {
  branchId: string;
  itemId: string;
  variantId: string | null;
  status: StockStatus;
  statusReason: string | null;
}): Omit<StockKeyDimensions, 'locationId'> {
  return {
    branchId: input.branchId,
    itemId: input.itemId,
    variantId: input.variantId,
    lotId: null,
    serialId: null,
    handlingUnitId: null,
    segmentId: null,
    status: input.status,
    statusReason: input.statusReason,
    ownerKind: 'own',
    ownerPartyId: null,
  };
}

/**
 * Each named variant must belong to its line's item. One read for every line
 * (R23); a missing or foreign variant is refused on `lines.<n>.variantId`.
 */
export async function assertInboundVariantsBelong(
  tx: AppDatabase,
  lines: readonly { itemId: string; variantId: string | null; field: string }[],
): Promise<void> {
  const withVariant = lines.flatMap((line) =>
    line.variantId === null ? [] : [{ ...line, variantId: line.variantId }],
  );
  if (withVariant.length === 0) {
    return;
  }
  const copies = await findItemVariantCopies(
    tx,
    withVariant.map((line) => line.variantId),
  );
  for (const line of withVariant) {
    const variant = copies.get(line.variantId);
    if (!variant || variant.itemId !== line.itemId) {
      return refuse(`${line.field}.variantId`, VARIANT_NOT_OF_ITEM, line.variantId);
    }
  }
}

/** Converts quantity and returns dimensions for both keys (no insert yet). */
export async function prepareInboundLineBody(options: {
  tx: AppDatabase;
  ports: InventoryPorts;
  field: string;
  item: ItemCopyRecord;
  quantity: { value: string; unit: string };
  variantId: string | null;
  branchId: string;
  status: StockStatus;
  statusReason: string | null;
  fromLocationId: string;
  toLocationId: string;
}): Promise<InboundLineDraft> {
  const base = await baseQuantityOf(options.tx, options.ports, {
    quantity: options.quantity,
    item: options.item,
    field: options.field,
  });
  const dimensions = inboundOwnDimensions({
    branchId: options.branchId,
    itemId: options.item.id,
    variantId: options.variantId,
    status: options.status,
    statusReason: options.statusReason,
  });
  return {
    quantity: options.quantity,
    base,
    fromDimensions: { ...dimensions, locationId: options.fromLocationId },
    toDimensions: { ...dimensions, locationId: options.toLocationId },
    itemId: options.item.id,
    variantId: options.variantId,
    status: options.status,
    statusReason: options.statusReason,
  };
}

/** Interns every draft's keys once in identity order, then fills the ids. */
export async function finishInboundLines(
  session: { tx: AppDatabase; stamp: WriteStamp },
  drafts: readonly InboundLineDraft[],
): Promise<PreparedInboundLine[]> {
  const idsByIdentity = await internStockKeysInOrder(
    session.tx,
    session.stamp,
    drafts.flatMap((draft) => [draft.fromDimensions, draft.toDimensions]),
  );
  return drafts.map((draft) => ({
    ...draft,
    fromStockKeyId: requireInternedKeyId(idsByIdentity, draft.fromDimensions),
    toStockKeyId: requireInternedKeyId(idsByIdentity, draft.toDimensions),
  }));
}

/** Raises on-hand at each to-key, sorted by key id so two posts cannot deadlock. */
export async function increaseInboundBalances(
  session: { tx: AppDatabase; stamp: WriteStamp },
  branchId: string,
  prepared: readonly PreparedInboundLine[],
): Promise<void> {
  const inKeyOrder = [...prepared].sort((left, right) =>
    left.toStockKeyId.localeCompare(right.toStockKeyId),
  );
  for (const entry of inKeyOrder) {
    await increaseBalance(session.tx, {
      tenantId: session.stamp.tenantId,
      branchId,
      stockKeyId: entry.toStockKeyId,
      qtyBase: entry.base.baseQuantity.value,
      actorId: session.stamp.actorId,
      at: session.stamp.at,
    });
  }
}

type NumberedInbound = {
  entry: PreparedInboundLine;
  lineId: string;
  lineNumber: number;
};

function numberedInboundLines(prepared: readonly PreparedInboundLine[]): NumberedInbound[] {
  return prepared.map((entry, index) => ({
    entry,
    lineId: uuidv7(),
    lineNumber: index + 1,
  }));
}

async function appendInboundLines(
  session: { tx: AppDatabase; stamp: WriteStamp },
  written: { branchId: string; movementId: string; numbered: readonly NumberedInbound[] },
): Promise<void> {
  await insertMovementLines(
    session.tx,
    session.stamp,
    written.numbered.map(({ entry, lineId, lineNumber }) => ({
      id: lineId,
      branchId: written.branchId,
      movementId: written.movementId,
      lineNumber,
      fromStockKeyId: entry.fromStockKeyId,
      toStockKeyId: entry.toStockKeyId,
      quantityValue: entry.quantity.value,
      quantityUnit: entry.quantity.unit,
      baseQuantity: entry.base.baseQuantity.value,
      conversionTier: entry.base.tier,
      conversionFactor: entry.base.factor,
    })),
  );
}

function inboundResultLines(numbered: readonly NumberedInbound[]): ReceiveResult['lines'] {
  return numbered.map(({ entry, lineId }) => ({
    lineId,
    itemId: entry.itemId,
    variantId: entry.variantId,
    toStockKeyId: entry.toStockKeyId,
    status: entry.status,
    statusReason: entry.statusReason,
  }));
}

/** Appends the inbound movement and its lines; result lines follow command order. */
export async function storeInboundLedger(
  session: {
    tx: AppDatabase;
    stamp: WriteStamp;
    actor: { label: string };
  },
  written: {
    branchId: string;
    movementType: string;
    commandId: string;
    businessDate: string;
    note: string | null;
    sourceDocument: SourceDocument | null;
    prepared: readonly PreparedInboundLine[];
  },
): Promise<PostedInbound> {
  const { tx, stamp, actor } = session;
  const movementId = uuidv7();
  await insertMovement(tx, stamp, {
    id: movementId,
    branchId: written.branchId,
    movementType: written.movementType,
    commandId: written.commandId,
    businessDate: written.businessDate,
    postedAt: stamp.at,
    postedByName: actor.label,
    sourceDocumentType: written.sourceDocument?.type ?? null,
    sourceDocumentId: written.sourceDocument?.id ?? null,
    sourceDocumentCode: written.sourceDocument?.code ?? null,
    reasonCode: null,
    note: written.note,
    dispositionId: null,
    reversalOf: null,
  });
  const numbered = numberedInboundLines(written.prepared);
  await appendInboundLines(session, { branchId: written.branchId, movementId, numbered });
  return {
    movementId,
    lineIds: numbered.map(({ lineId }) => lineId),
    lines: inboundResultLines(numbered),
  };
}

/** The active branch must be in the caller's scope. */
export function assertBranchInScope(
  scope: { branchIds: readonly string[] },
  branchId: string,
): void {
  if (!scope.branchIds.includes(branchId)) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field: 'branch', message: `The branch ${branchId} is outside your scope.` }],
    });
  }
}

/** Receive-shaped command result plus the movement audit row. */
export function inboundCommandOutcome(options: {
  commandId: string;
  branchId: string;
  movementType: string;
  posted: PostedInbound;
  auditFields?: { field: string; after: string | number | null }[];
}) {
  const result = receiveResultSchema.parse({
    commandId: options.commandId,
    movementId: options.posted.movementId,
    lineIds: options.posted.lineIds,
    lines: options.posted.lines,
  });
  return {
    result,
    auditedRows: [
      {
        entity: 'movement' as const,
        entityId: options.posted.movementId,
        action: 'insert' as const,
        branchId: options.branchId,
        fields: [
          { field: 'movement_type', after: options.movementType },
          { field: 'line_count', after: options.posted.lines.length },
          ...(options.auditFields ?? []),
        ],
      },
    ],
  };
}
