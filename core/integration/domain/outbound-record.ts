import {
  outboundRecordSchema,
  type OutboundRecord,
  type OutboundRecordKind,
  type StockMovedEvent,
} from '@loomtiq/contracts';
import { orderLinksOf, type GoodsReceiptOfEvent } from './goods-receipt-lines';
import { OutboundRecordProblem } from './outbound-record-problem';

type EventLine = StockMovedEvent['lines'][number];

/** The codes of the ids an event names. A place also says whether it is virtual, such as the adjustment place. */
export interface MasterCodes {
  readonly branch: { readonly id: string; readonly code: string };
  readonly items: ReadonlyMap<string, string>;
  readonly variants: ReadonlyMap<string, string>;
  readonly lots: ReadonlyMap<string, string>;
  /** The parties that own stock held here for them. */
  readonly parties: ReadonlyMap<string, string>;
  readonly locations: ReadonlyMap<string, { readonly code: string; readonly virtual: boolean }>;
}

interface RecordSource {
  /** A `status_changed` event has the same shape. */
  readonly event: StockMovedEvent;
  readonly flowKey: OutboundRecordKind;
  readonly masters: MasterCodes;
  /** Only for the goods receipt flow. Null when the movement names none. */
  readonly goodsReceipt: GoodsReceiptOfEvent | null;
}

function codedRef(codes: ReadonlyMap<string, string>, id: string, master: string) {
  const code = codes.get(id);
  if (code === undefined) {
    throw new OutboundRecordProblem(`${master} ${id} has no code.`);
  }
  return { id, code };
}

function locationOf(masters: MasterCodes, id: string) {
  const location = masters.locations.get(id);
  if (location === undefined) {
    throw new OutboundRecordProblem(`Location ${id} has no code.`);
  }
  return { ref: { id, code: location.code }, virtual: location.virtual };
}

function headerOf({ event, masters }: RecordSource) {
  return {
    movementId: event.movementId,
    commandId: event.commandId,
    branch: masters.branch,
    businessDate: event.businessDate,
    occurredAt: event.occurredAt,
    reversalOf: event.reversalOf,
  };
}

/** What every kind of line carries. Lot and owner are the same at both ends of a movement line. */
function lineBaseOf(line: EventLine, masters: MasterCodes) {
  const { lotId, ownerKind, ownerPartyId } = line.to;
  return {
    lineNumber: line.lineNumber,
    item: codedRef(masters.items, line.itemId, 'Item'),
    variant: line.variantId === null ? null : codedRef(masters.variants, line.variantId, 'Variant'),
    quantity: line.quantity,
    baseQuantity: line.baseQuantity,
    lotCode: lotId === null ? null : codedRef(masters.lots, lotId, 'Lot').code,
    owner: {
      kind: ownerKind,
      party: ownerPartyId === null ? null : codedRef(masters.parties, ownerPartyId, 'Party'),
    },
  };
}

function movedLineOf(line: EventLine, masters: MasterCodes) {
  return {
    ...lineBaseOf(line, masters),
    fromLocation: locationOf(masters, line.from.locationId).ref,
    toLocation: locationOf(masters, line.to.locationId).ref,
    status: line.from.status,
  };
}

function adjustmentLineOf(line: EventLine, masters: MasterCodes) {
  const from = locationOf(masters, line.from.locationId);
  const to = locationOf(masters, line.to.locationId);
  if (from.virtual === to.virtual) {
    throw new OutboundRecordProblem(
      `Line ${line.lineNumber} is an adjustment from ${from.ref.code} to ${to.ref.code}: exactly one of them must be a virtual place.`,
    );
  }
  const gain = from.virtual;
  return {
    ...lineBaseOf(line, masters),
    location: gain ? to.ref : from.ref,
    status: line.to.status,
    direction: gain ? 'gain' : 'loss',
  };
}

function statusChangeLineOf(line: EventLine, masters: MasterCodes) {
  return {
    ...lineBaseOf(line, masters),
    location: locationOf(masters, line.to.locationId).ref,
    fromStatus: line.from.status,
    toStatus: line.to.status,
  };
}

function goodsReceiptOf({ event, masters, goodsReceipt }: RecordSource) {
  if (goodsReceipt === null) {
    throw new OutboundRecordProblem('The receipt names no goods receipt.');
  }
  const orderLinks = orderLinksOf(event, goodsReceipt);
  return {
    goodsReceipt: { id: goodsReceipt.id, number: goodsReceipt.number },
    supplier: goodsReceipt.supplier,
    lines: event.lines.map((line) => ({
      ...lineBaseOf(line, masters),
      toLocation: locationOf(masters, line.to.locationId).ref,
      status: line.to.status,
      purchaseOrder: orderLinks.get(line.lineId) ?? null,
    })),
  };
}

/** What a kind of record carries beside its header. */
function contentOf(source: RecordSource) {
  const { event, flowKey, masters } = source;
  switch (flowKey) {
    case 'goods_receipt':
      return goodsReceiptOf(source);
    case 'production_issue':
      return {
        sourceDocument: event.sourceDocument,
        lines: event.lines.map((line) => movedLineOf(line, masters)),
      };
    case 'transfer':
      return { lines: event.lines.map((line) => movedLineOf(line, masters)) };
    case 'adjustment':
      return {
        reasonCode: event.reasonCode,
        lines: event.lines.map((line) => adjustmentLineOf(line, masters)),
      };
    case 'status_change':
      return {
        reasonCode: event.reasonCode,
        lines: event.lines.map((line) => statusChangeLineOf(line, masters)),
      };
  }
}

/**
 * The record of one event, with one line per movement line. A reversal is written as inventory
 * posted it, with its ends swapped: `reversalOf` tells the adapter to undo the first document.
 * Throws `OutboundRecordProblem` when the event cannot be written down.
 */
export function buildOutboundRecord(source: RecordSource): OutboundRecord {
  return outboundRecordSchema.parse({
    kind: source.flowKey,
    ...headerOf(source),
    ...contentOf(source),
  });
}
