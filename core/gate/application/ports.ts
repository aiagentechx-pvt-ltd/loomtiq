import type { AppDatabase } from '@loomtiq/db';
import type { BranchClock } from '../domain/slot-lateness';
import type { GateStopReasonEntry } from '../pack/stop-reasons-topic';

/** What the owner of expected receipts tells gate about one id. */
export interface ExpectedReceiptRecord {
  readonly id: string;
  /** Null until the expected receipt is submitted. */
  readonly number: string | null;
  readonly status: string;
  readonly branchId: string;
}

type Lookup<TRecord> = (
  tx: AppDatabase,
  ids: readonly string[],
) => Promise<ReadonlyMap<string, TRecord>>;

/** Gate has no time zone: the host knows the branch's. Asked before a transaction is opened. */
export type BranchClockOf = (branchId: string) => Promise<BranchClock>;

/** A vehicle that has just checked in at a branch's gate. */
export interface VehicleArrival {
  readonly tenantId: string;
  readonly branchId: string;
  readonly gateVisitId: string;
  readonly vehicleRef: string;
}

/** Which passes of a branch the register asks a source for, newest issued first. */
export interface GatePassPage {
  readonly branchId: string;
  /** Only passes after this one in newest-first order; the larger id is the newer in one instant. */
  readonly after?: { readonly issuedAt: Date; readonly gatePassId: string } | undefined;
  /** Any part of the pass, vehicle, document or paper number. */
  readonly search?: string | undefined;
  readonly limit: number;
}

/** What the module that issued a gate pass tells the register about it. */
export interface GatePassRecord {
  readonly gatePassId: string;
  readonly number: string;
  readonly vehicleRef: string;
  readonly driverName: string;
  readonly sealRef: string | null;
  /** The supplier or the customer. */
  readonly partyName: string;
  /** The expected receipt or the dispatch the pass was issued for. */
  readonly document: { readonly id: string; readonly number: string | null };
  readonly paperRef: string | null;
  readonly issuedAt: Date;
  readonly isCancelled: boolean;
}

/** An outbound pass also knows when its vehicle left: a dispatch has no gate visit. */
export interface OutboundGatePassRecord extends GatePassRecord {
  readonly leftAt: Date | null;
}

type GatePassSource<TRecord> = (tx: AppDatabase, page: GatePassPage) => Promise<readonly TRecord[]>;

/** The host wires each port to the module that owns the data. Gate imports no peer module. */
export interface GatePorts {
  /** Runs under the caller's row-level security; an id the caller cannot see is left out. */
  readonly lookupExpectedReceipts: Lookup<ExpectedReceiptRecord>;
  /**
   * Called after a gate-in commits, so the people who receive at the branch hear about it. Best
   * effort: a failure is logged and the gate-in stands. A replay calls it again with the same
   * visit, and the host sends nothing new for it.
   */
  readonly vehicleArrived?: (arrival: VehicleArrival) => Promise<void>;
  /** Why a vehicle may be stopped, from the edition's pack. With none, every reason is refused. */
  readonly stopReasons?: () => readonly GateStopReasonEntry[];
  /** The words of each reason code. A screen shows the code of one that has none. */
  readonly stopReasonLabels?: ReadonlyMap<string, string>;
  /** The inbound passes of the register. Optional, so that a host can run the gate without purchasing. */
  readonly inboundGatePasses?: GatePassSource<GatePassRecord>;
  /** The outbound passes of the register. An edition without shipping gives none. */
  readonly outboundGatePasses?: GatePassSource<OutboundGatePassRecord>;
}
