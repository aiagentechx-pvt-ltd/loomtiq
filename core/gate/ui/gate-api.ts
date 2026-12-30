import type {
  AssignDockDoorInput,
  AssignDockDoorResult,
  BookDockSlotInput,
  CancelDockSlotInput,
  ChangeDockSlotInput,
  DockDoorResult,
  DockDoors,
  DockDoorsQuery,
  DockSchedule,
  DockScheduleQuery,
  DockSlot,
  DockSlotResult,
  GatePassRegister,
  GatePassRegisterQuery,
  GateStop,
  GateStopReason,
  GateStopResult,
  GateStops,
  GateStopSummary,
  GateStopsQuery,
  GateVisit,
  GateVisitResult,
  HoldVehicleInput,
  OnSiteVisits,
  OnSiteVisitsQuery,
  RecordGateInInput,
  RecordGateOutInput,
  SaveDockDoorInput,
  TurnHeldVehicleAwayInput,
  TurnVehicleAwayInput,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type GateWriteResult =
  { ok: true; visit: GateVisitResult } | { ok: false; failure: WriteFailureBody };

export type GateStopWriteResult =
  { ok: true; stop: GateStopResult } | { ok: false; failure: WriteFailureBody };

export type DockDoorWriteResult =
  { ok: true; door: DockDoorResult } | { ok: false; failure: WriteFailureBody };

export type AssignDoorWriteResult =
  { ok: true; assigned: AssignDockDoorResult } | { ok: false; failure: WriteFailureBody };

export type DockSlotWriteResult =
  { ok: true; slot: DockSlotResult } | { ok: false; failure: WriteFailureBody };

/** Expected receipts the guard may attach to a new gate-in. The host loads them. */
export interface ExpectedReceiptChoice {
  expectedReceiptId: string;
  expectedReceiptNumber: string;
  supplier: { code: string; name: string };
  /** The last time its vehicle was held or turned away, until the receipt comes in. */
  newestStop?: GateStopSummary;
}

/** The gate screen talks to this port. The HTTP client and the sample store both fit. */
export interface GateApi {
  /** One page of the visits on site, newest gate-in first. No query is the first page. */
  onSite(query?: OnSiteVisitsQuery): Promise<OnSiteVisits>;
  visit(gateVisitId: string): Promise<GateVisit | null>;
  /** Every command throws when the server did not judge the command, so it can be sent again. */
  recordGateIn(command: RecordGateInInput): Promise<GateWriteResult>;
  recordGateOut(command: RecordGateOutInput): Promise<GateWriteResult>;
  /** One page of the vehicles stopped at the gate, newest first. No status is the held ones. */
  stops(query?: GateStopsQuery): Promise<GateStops>;
  stop(gateStopId: string): Promise<GateStop | null>;
  /** The reasons the edition lists, in its order. */
  stopReasons(): Promise<GateStopReason[]>;
  holdVehicle(command: HoldVehicleInput): Promise<GateStopWriteResult>;
  turnVehicleAway(command: TurnVehicleAwayInput): Promise<GateStopWriteResult>;
  turnHeldVehicleAway(command: TurnHeldVehicleAwayInput): Promise<GateStopWriteResult>;
  /** The branch's dock doors in code order, each with the vehicle on it. No status is all of them. */
  dockDoors(query?: DockDoorsQuery): Promise<DockDoors>;
  saveDockDoor(command: SaveDockDoorInput): Promise<DockDoorWriteResult>;
  assignDockDoor(command: AssignDockDoorInput): Promise<AssignDoorWriteResult>;
  /** The active doors, each with the vehicle on it now and its booked slots of the date. */
  dockSchedule(query: DockScheduleQuery): Promise<DockSchedule>;
  dockSlot(dockSlotId: string): Promise<DockSlot | null>;
  bookDockSlot(command: BookDockSlotInput): Promise<DockSlotWriteResult>;
  changeDockSlot(command: ChangeDockSlotInput): Promise<DockSlotWriteResult>;
  cancelDockSlot(command: CancelDockSlotInput): Promise<DockSlotWriteResult>;
  /** One page of the branch's gate passes of both directions, newest issued first. */
  passRegister(query?: GatePassRegisterQuery): Promise<GatePassRegister>;
}
