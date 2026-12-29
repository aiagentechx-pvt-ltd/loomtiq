import type {
  HoldReasonList,
  HandlingUnitView,
  LedgerPage,
  LedgerQuery,
  MovementListQuery,
  MovementPage,
  MovementQuery,
  MovementView,
  NearlyFullPlaces,
  PickOrder,
  PickOrderQuery,
  PlaceRack,
  PutAwayQueuePage,
  PutAwayQueueQuery,
  ScanResult,
  StockLine,
  StockPage,
  StockGroupPage,
  StockGroupQuery,
  StockQuery,
  StockStateLabels,
  StockSummary,
  StockSummaryQuery,
} from '@loomtiq/contracts';

/** The stock explorer and the storekeeper home talk to this port. The HTTP client and the sample store both fit. */
export interface InventoryReadApi {
  stockStateLabels(): Promise<StockStateLabels>;
  /** One row per state and unit. */
  stockSummary(query: StockSummaryQuery): Promise<StockSummary>;
  stock(query: StockQuery): Promise<StockPage>;
  /** Stock summed by item and lot, or by place. Units of measure stay apart. */
  stockGroups(query: StockGroupQuery): Promise<StockGroupPage>;
  /** Resolves to null when no line has this key. */
  stockLine(stockKeyId: string): Promise<StockLine | null>;
  /** The unit, what it holds and what sits in it. Resolves to null when no unit has this id. */
  handlingUnit(handlingUnitId: string): Promise<HandlingUnitView | null>;
  /** The item's available stock in the order the default allocation policy takes it, whole handling units as one row. */
  pickOrder(query: PickOrderQuery): Promise<PickOrder>;
  ledger(query: LedgerQuery): Promise<LedgerPage>;
  /** One posted movement with a page of its lines. Resolves to null when no movement has this id. */
  movement(movementId: string, query: MovementQuery): Promise<MovementView | null>;
  /** Posted movements, newest first. */
  movements(query: MovementListQuery): Promise<MovementPage>;
  /** Received stock waiting for put-away, one row per outermost handling unit or loose stock line, with the rows per bucket. */
  putAwayQueue(query: PutAwayQueueQuery): Promise<PutAwayQueuePage>;
  /** The reasons of the edition's pack a person can hold stock for; none when it lists none. */
  holdReasons(): Promise<HoldReasonList>;
  /** The rack a place sits on and every place on it; no rack gives no places. A place out of scope rejects. */
  placeRack(locationId: string): Promise<PlaceRack>;
  /** The places that reach the pack's percent of their capacity; none, and a null percent, without one. */
  nearlyFullPlaces(): Promise<NearlyFullPlaces>;
  /** Everything a scanned or typed code names. Resolves to null when the code is not a readable label. */
  scan(scanned: string): Promise<ScanResult | null>;
}
