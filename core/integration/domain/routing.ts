import { inventoryEventNames, type OutboundRecordKind } from '@loomtiq/contracts';

const REVERSAL = 'reversal';

/** A flow; or the flow of the movement it reverses; or no flow, for a known type or an unknown one. */
export type EventRoute = OutboundRecordKind | 'follow_original' | 'not_sent' | 'not_routed';

/** The routing table of design/integration-design.md section 5, by movement type. */
const routeOfStockMoved: ReadonlyMap<string, EventRoute> = new Map<string, EventRoute>([
  ['receipt', 'goods_receipt'],
  ['transfer', 'transfer'],
  ['adjustment', 'adjustment'],
  ['issue_production', 'production_issue'],
  [REVERSAL, 'follow_original'],
  // Sent once, through the movement's `status_changed` event.
  ['status_change', 'not_sent'],
  ['put_away', 'not_sent'],
  ['return_production', 'not_sent'],
  ['issue_general', 'not_sent'],
  ['ship', 'not_sent'],
  ['scrap', 'not_sent'],
  ['production', 'not_sent'],
  ['opening_balance', 'not_sent'],
  ['pack', 'not_sent'],
  ['unpack', 'not_sent'],
]);

/**
 * Where an outbox event goes. `follow_original` means the flow of the original's own `stock_moved`
 * delivery: a reversed status change has none, so its `stock_moved` event is not sent a second time.
 */
export function routeEvent(event: {
  readonly eventName: string;
  readonly movementType: string;
}): EventRoute {
  if (event.eventName === inventoryEventNames.statusChanged) {
    return 'status_change';
  }
  if (event.eventName !== inventoryEventNames.stockMoved) {
    return 'not_routed';
  }
  return routeOfStockMoved.get(event.movementType) ?? 'not_routed';
}
