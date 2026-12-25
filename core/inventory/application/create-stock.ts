import {
  inventoryCommandErrors,
  receiveResultSchema,
  stockStatuses,
  type ReceiveResult,
  type SourceDocument,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage, type WriteStamp } from '@loomtiq/write';
import { z } from 'zod';
import { type BaseQuantity } from '../domain/base-quantity';
import type { MovementLineProblem } from '../domain/movement-type';
import type { StockKeyDimensions } from '../domain/stock-key';
import { findItemVariantCopies, type ItemCopyRecord } from '../infra/item-copy-repository';
import { insertMovement, insertMovementLines, type NewMovement } from '../infra/ledger-repository';
import { internStockKeysInOrder, requireInternedKeyId } from '../infra/stock-key-repository';
import { assertStockNotFrozen, freezeLinesOfInbound } from './count-freeze';
import { baseQuantityOf, refuse, refuseWith } from './line-support';
import { increaseBalancesTogether } from './balance-changes';
import { appendMovementEvents } from './movement-events';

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

interface MadeLotAudit {
  readonly id: string;
  readonly code: string;
  readonly itemId: string;
}

interface MadeUnitAudit {
  readonly id: string;
  readonly code: string;
  readonly typeKey: string;
  readonly parentHandlingUnitId: string | null;
}

export interface PostedInbound {
  readonly movementId: string;
  readonly lineIds: string[];
  readonly lines: ReceiveResult['lines'];
  readonly lotsMade: readonly MadeLotAudit[];
  readonly unitsMade: readonly MadeUnitAudit[];
}

/** Turns a movement-line check failure into a write refusal on the named field. */
export function refuseMovementLineProblem(field: string, problem: MovementLineProblem): never {
  if (problem.problem === 'route_not_allowed') {
    return refuseWith(inventoryCommandErrors.routeNotAllowed, field, problem.value);
  }
  return refuse(field, problem.problem, problem.value);
}

/** Own-stock dimensions for a new inbound key (receipt, opening or production output). */
export function inboundOwnDimensions(input: {
  branchId: string;
  itemId: string;
  variantId: string | null;
  lotId: string | null;
  handlingUnitId: string | null;
  status: StockStatus;
  statusReason: string | null;
}): Omit<StockKeyDimensions, 'locationId'> {
  return {
    branchId: input.branchId,
    itemId: input.itemId,
    variantId: input.variantId,
    lotId: input.lotId,
    serialId: null,
    handlingUnitId: input.handlingUnitId,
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
export function prepareInboundLineBody(options: {
  unitCodes: ReadonlyMap<string, string>;
  field: string;
  item: ItemCopyRecord;
  quantity: { value: string; unit: string };
  variantId: string | null;
  lotId: string | null;
  handlingUnitId: string | null;
  branchId: string;
  status: StockStatus;
  statusReason: string | null;
  fromLocationId: string;
  toLocationId: string;
}): InboundLineDraft {
  const base = baseQuantityOf(options.unitCodes, {
    quantity: options.quantity,
    item: options.item,
    field: options.field,
  });
  const dimensions = inboundOwnDimensions({
    branchId: options.branchId,
    itemId: options.item.id,
    variantId: options.variantId,
    lotId: options.lotId,
    handlingUnitId: options.handlingUnitId,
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

/** Raises on-hand at every to-key in one statement; two posts cannot deadlock (stock key order). */
export async function increaseInboundBalances(
  session: { tx: AppDatabase; stamp: WriteStamp },
  branchId: string,
  prepared: readonly PreparedInboundLine[],
): Promise<void> {
  await increaseBalancesTogether(
    session,
    branchId,
    prepared.map((entry) => ({
      stockKeyId: entry.toStockKeyId,
      qtyBase: entry.base.baseQuantity.value,
    })),
  );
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

/** Appends the inbound movement, its lines and its events; result lines follow command order. */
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
  await assertStockNotFrozen(tx, freezeLinesOfInbound(written.prepared));
  const movementId = uuidv7();
  const movement: NewMovement = {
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
  };
  await insertMovement(tx, stamp, movement);
  const numbered = numberedInboundLines(written.prepared);
  await appendInboundLines(session, { branchId: written.branchId, movementId, numbered });
  await appendMovementEvents(session, movement, numbered);
  return {
    movementId,
    lineIds: numbered.map(({ lineId }) => lineId),
    lines: inboundResultLines(numbered),
    lotsMade: [],
    unitsMade: [],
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

/** One audit row for each lot a posting made. */
export function madeLotAuditRows(lotsMade: readonly MadeLotAudit[]) {
  return lotsMade.map((made) => ({
    entity: 'lot' as const,
    entityId: made.id,
    action: 'insert' as const,
    branchId: null,
    fields: [
      { field: 'code', after: made.code },
      { field: 'item_id', after: made.itemId },
    ],
  }));
}

/** One audit row for each handling unit a posting made. */
export function madeUnitAuditRows(unitsMade: readonly MadeUnitAudit[]) {
  return unitsMade.map((made) => ({
    entity: 'handling_unit' as const,
    entityId: made.id,
    action: 'insert' as const,
    branchId: null,
    fields: [
      { field: 'code', after: made.code },
      { field: 'type_key', after: made.typeKey },
      { field: 'parent_handling_unit_id', after: made.parentHandlingUnitId },
    ],
  }));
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
      ...madeLotAuditRows(options.posted.lotsMade),
      ...madeUnitAuditRows(options.posted.unitsMade),
    ],
  };
}
