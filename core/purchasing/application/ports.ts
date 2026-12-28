import type {
  CreateInspectionRequestInput,
  GateStopStatus,
  InspectionRequestResult,
  packageTypesSchema,
  ReceiveCommand,
  ReceiveResult,
  StockAttribute,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { ResolvedScope, VerifiedAuthContext } from '@loomtiq/tenancy';
import type { CommandSession } from '@loomtiq/write';
import type { z } from 'zod';
import type { PackageWeightRules, RestClosureReasons, WordedReason } from '../domain';
import type { ReceiptReleases } from '../domain/dock-to-stock';

/** What another module's lookup returns for one id. */
export interface NamedRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
}

type Lookup<TRecord> = (
  tx: AppDatabase,
  ids: readonly string[],
) => Promise<ReadonlyMap<string, TRecord>>;

/** Records by code, ignoring case. A code that matches nothing is left out. */
type LookupByCode<TRecord> = (
  tx: AppDatabase,
  codes: readonly string[],
) => Promise<readonly TRecord[]>;

/** One unit of the unit list: its decimals are the most a quantity in it may have. */
export interface UnitRecord {
  readonly code: string;
  readonly standardCode: string;
  readonly decimals: number;
  readonly active: boolean;
}

/** What the external system a branch is connected to allows for a quantity entered in one unit. */
export type EntryDecimals =
  | { readonly kind: 'not_connected' }
  | { readonly kind: 'unit_not_mapped' }
  | { readonly kind: 'limit'; readonly decimals: number };

/** Units a quantity is entered in, at a branch of the transaction's scope. */
export interface EnteredUnits {
  /** A branch outside it is refused: its connection is hidden and would look like none. */
  readonly scope: ResolvedScope;
  readonly branchId: string;
  readonly unitCodes: readonly string[];
}

/** A command of another module, run inside this command's transaction. */
export interface CrossModuleCall<TCommand> {
  readonly executeNested: CommandSession<unknown>['executeNested'];
  readonly branchId: string;
  /** The branch's company; the host's nested quality adapter needs it for numbering. */
  readonly companyId: string;
  readonly command: TCommand;
}

/** One package type the edition offers, with the attributes a package of it may carry. */
export type PackageType = z.infer<typeof packageTypesSchema>['rows'][number];

/** One declared attribute that does not fit its package type: required but absent, or not allowed or not valid. */
export interface PackageAttributeProblem {
  readonly attributeCode: string;
  readonly problem: 'missing' | 'invalid';
}

/** The stop at the gate that a visit was let in from, as the gate module reports it. */
export interface LetInStop {
  readonly gateStopId: string;
  readonly reasonCode: string;
  readonly stoppedAt: Date;
}

/** The newest gate visit that names an expected receipt, as the gate module reports it. */
export interface GateArrival {
  readonly gateVisitId: string;
  readonly gateInAt: Date;
  /** Null while the vehicle is on site. */
  readonly gateOutAt: Date | null;
  /** Every expected receipt of the visit, the asked one included. */
  readonly expectedReceiptIds: readonly string[];
  /** The stop the vehicle was let in from. Null or absent when it was let in at once. */
  readonly letInFromStop?: LetInStop | null;
}

/** The newest stop at the gate that names an expected receipt, as the gate module reports it. */
export interface NewestGateStop {
  readonly gateStopId: string;
  readonly status: GateStopStatus;
  readonly reasonCode: string;
  readonly stoppedAt: Date;
  /** Null while the vehicle is held. */
  readonly decidedAt: Date | null;
}

/** One of the visits that name an expected receipt. Same fields as the newest visit. */
export type GateVisit = GateArrival;

/** The host wires each port to the module that owns the data. Purchasing imports no peer module. */
export interface PurchasingPorts {
  readonly lookupItems: Lookup<NamedRecord>;
  /** Unit records by unit code, as asked. A code not in the unit list is absent. */
  readonly lookupUnits: Lookup<UnitRecord>;
  /**
   * The answer for every unit code asked, at one branch (ADR-0012). It is required, so that a host
   * cannot leave the limit out unnoticed.
   */
  readonly entryDecimals: (
    tx: AppDatabase,
    asked: EnteredUnits,
  ) => Promise<ReadonlyMap<string, EntryDecimals>>;
  readonly lookupSuppliers: Lookup<NamedRecord>;
  /** Items by code, as a file names them; the host wires master data's lookup. */
  readonly lookupItemsByCode: LookupByCode<NamedRecord>;
  /** Suppliers by code, as a file names them; the host wires master data's lookup. */
  readonly lookupSuppliersByCode: LookupByCode<NamedRecord>;
  readonly lookupLocations: Lookup<{ readonly id: string; readonly code: string }>;
  /** The company a branch belongs to, for number allocation. */
  readonly companyOfBranch: (auth: VerifiedAuthContext, branchId: string) => Promise<string>;
  /** The package types of the edition, with their words, attribute units and decimals. */
  readonly packageTypes: () => readonly PackageType[];
  /** Every problem with the attributes declared on a package of a known type; empty when they fit. */
  readonly checkPackageAttributes: (
    typeKey: string,
    attributes: readonly StockAttribute[],
  ) => readonly PackageAttributeProblem[];
  /** The newest gate visit for each expected receipt id; one with no visit is left out. */
  readonly findGateArrivals: (
    tx: AppDatabase,
    expectedReceiptIds: readonly string[],
  ) => Promise<ReadonlyMap<string, GateArrival>>;
  /**
   * The newest stop at the gate of each expected receipt id, while no newer visit exists. One with
   * no such stop is left out. Absent means "not known": the board shows no stop.
   */
  readonly findNewestGateStops?: (
    tx: AppDatabase,
    expectedReceiptIds: readonly string[],
  ) => Promise<ReadonlyMap<string, NewestGateStop>>;
  /** The edition's words for each stop reason code. Absent means "no words": the code stands alone. */
  readonly gateStopReasonLabels?: ReadonlyMap<string, string>;
  /**
   * For each item id asked, whether it is tracked by lot. Inventory refuses a tracked item
   * without a lot and any other item with one, so it is required: a host cannot leave it out unnoticed.
   */
  readonly itemsTrackedByLot: (
    tx: AppDatabase,
    itemIds: readonly string[],
  ) => Promise<ReadonlyMap<string, boolean>>;
  readonly receiveStock: (call: CrossModuleCall<ReceiveCommand>) => Promise<ReceiveResult>;
  readonly createInspectionRequest: (
    call: CrossModuleCall<CreateInspectionRequestInput>,
  ) => Promise<InspectionRequestResult>;
  /**
   * For each item id asked, whether it is kept in handling units. An item the answer leaves out is
   * not refused. Absent means "not checked": a scan is not refused for its item, and every package
   * reads as kept.
   */
  readonly itemsKeptInUnits?: (
    tx: AppDatabase,
    itemIds: readonly string[],
  ) => Promise<ReadonlyMap<string, boolean>>;
  /** The edition's package weight tolerance and reasons. Absent means "no tolerance: weighings are not checked". */
  readonly packageWeightRules?: () => PackageWeightRules;
  /** The edition's reasons to flag a package while receiving. Absent means "none: a package cannot be flagged". */
  readonly packageIssueReasons?: () => readonly WordedReason[];
  /** The edition's reasons to close what is still expected. Absent means "none: a rest cannot be closed". */
  readonly restClosureReasons?: () => RestClosureReasons;
  /**
   * What quality decided on the lots of these goods receipts. A receipt with no inspection request is
   * left out. Absent means "not known": no dock-to-stock time is given, because stock may be on hold.
   */
  readonly findReceiptReleases?: (
    tx: AppDatabase,
    asked: { branchId: string; goodsReceiptIds: readonly string[] },
  ) => Promise<ReadonlyMap<string, ReceiptReleases>>;
  /**
   * Every visit of each expected receipt id, oldest gate-in first. An expected receipt with no visit
   * is left out. Absent means "use the newest visit only", as `findGateArrivals` reports it.
   */
  readonly findGateVisitsOfReceipts?: (
    tx: AppDatabase,
    expectedReceiptIds: readonly string[],
  ) => Promise<ReadonlyMap<string, readonly GateVisit[]>>;
}
