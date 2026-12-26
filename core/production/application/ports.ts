import type {
  CancelMaterialRequestCommand,
  CancelMaterialRequestResult,
  CloseMaterialRequestCommand,
  CloseMaterialRequestResult,
  CreateInspectionRequestInput,
  InspectionRequestResult,
  IssueAgainstRequestCommand,
  IssueAgainstRequestResult,
  IssueToProductionCommand,
  IssueUnitsAgainstRequestCommand,
  IssueUnitsAgainstRequestResult,
  MoveHandlingUnitsCommand,
  MoveHandlingUnitsResult,
  MovementResult,
  PlaceResult,
  RaiseMaterialRequestCommand,
  RaiseMaterialRequestResult,
  ProductionOrderPosting,
  ProductionReportCommand,
  ProductionResult,
  ReturnFromProductionCommand,
  ReverseDocumentMovementCommand,
  stockStatuses,
  TransferCommand,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { Quantity } from '@loomtiq/quantity';
import type { CommandSession } from '@loomtiq/write';
import type { PostedMovement } from '../domain';
import type { ExtraLineReason } from '../pack/extra-line-reasons-topic';

/** An item of master data, active or not. Production never imports master data; the host looks it up. */
export interface ItemRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly baseUnit: string;
  readonly baseDecimals: number;
}

export interface ItemVariantRecord {
  readonly id: string;
  readonly itemId: string;
  readonly code: string;
  readonly label: string;
  readonly active: boolean;
}

/** A stock location. Orders are made at one of type `production`. */
export interface PlaceRecord {
  readonly id: string;
  readonly code: string;
  readonly branchId: string;
  readonly locationType: string;
  readonly active: boolean;
}

/** The material request of an order, as inventory has it now. */
export interface HeldRequest {
  readonly materialRequestId: string;
  readonly number: string;
  readonly version: number;
  /** Neither cancelled nor closed, so it may still hold stock. */
  readonly isOpen: boolean;
  /** Some of its stock was issued, whatever became of the request later. */
  readonly hasIssues: boolean;
  /** Its lines that are not issued in full. None when it is no longer open. */
  readonly linesToIssue: readonly {
    readonly id: string;
    readonly itemId: string;
    readonly variantId: string | null;
  }[];
}

/** Loose stock that inventory keeps for a material request. */
interface RequestHold {
  readonly reservationId: string;
  readonly stockKeyId: string;
  /** What it still holds, in the base unit of the item. */
  readonly quantity: Quantity;
}

/** What a command moves to a production place, consumes there and brings in, over all its postings. */
interface StockToLock {
  readonly branchId: string;
  /** The request whose holds an issue lets go. */
  readonly materialRequestId: string | null;
  readonly moved: readonly { readonly stockKeyId: string; readonly toLocationId: string }[];
  readonly movedUnits: readonly {
    readonly handlingUnitId: string;
    readonly toLocationId: string;
  }[];
  /** Stock that is consumed where it lies already, and stored stock that one report of the command fills and a later one consumes. */
  readonly consumedKeyIds: readonly string[];
  readonly produced: ProductionReportCommand['produced'];
}

/**
 * Stock of inventory at one place: one lot in one status. Those never change on a stock key, because
 * a move or a new status puts the stock on another key.
 */
export interface StockRecord {
  readonly id: string;
  readonly branchId: string;
  readonly itemId: string;
  readonly variantId: string | null;
  readonly placeId: string;
  readonly status: (typeof stockStatuses)[number];
  /** Null for an item that is not tracked by lot. */
  readonly lotId: string | null;
  readonly lotCode: string | null;
  /** The last day the lot may be used. Null when the lot has none. */
  readonly expiresOn: string | null;
  /** The handling unit that holds it. Null for loose stock. */
  readonly handlingUnitId: string | null;
  /** All that lies there, reserved or not, in the base unit of the item. */
  readonly onHand: Quantity;
}

/** A lot of inventory, whatever is left of it. */
export interface LotRecord {
  readonly id: string;
  readonly code: string;
  readonly manufactureDate: string | null;
  /** Its measured values by attribute key. Those without a unit are left out. */
  readonly attributes: ReadonlyMap<string, Quantity>;
}

/** A handling unit of inventory, wherever it is. */
export interface HandlingUnitRecord {
  readonly id: string;
  readonly code: string;
  readonly branchId: string;
  /** Null when it holds nothing. */
  readonly placeId: string | null;
  /** The stock in it, and in the units inside it. */
  readonly stockKeyIds: readonly string[];
}

/** Records by id, in one call and in the caller's transaction. An unknown id is left out. */
type LookupByIds<Found> = (
  tx: AppDatabase,
  ids: readonly string[],
) => Promise<ReadonlyMap<string, Found>>;

/** How a lot is found: a code names one lot of an item. */
export interface LotName {
  readonly itemId: string;
  readonly code: string;
}

/** A stored lot and the document whose movement made it. */
export interface LotOrigin extends LotName {
  /** Null when that is not known: the movement names no document, or the caller may not see it. */
  readonly madeBy: {
    readonly type: string;
    readonly id: string | null;
    readonly code: string;
  } | null;
}

/** A command of another module, run in this command's transaction and under the caller's own rights. */
interface CrossModuleCall<Command> {
  readonly executeNested: CommandSession<unknown>['executeNested'];
  readonly branchId: string;
  readonly command: Command;
}

/** The lot that an output went into. */
export interface LotOfOutput {
  readonly itemId: string;
  readonly variantId: string | null;
  readonly lotCode: string;
}

/** A stock key that is held until its inspection. */
export interface UninspectedStock extends LotOfOutput {
  readonly stockKeyId: string;
  /** Null for loose stock. */
  readonly handlingUnitCode: string | null;
  /** All that lies there, in the base unit of the item. */
  readonly onHand: Quantity;
}

/** A movement that names an order, as a person sees it. */
export type OrderPosting = Omit<ProductionOrderPosting, 'reversedBy'>;

/** The host wires each port. They are optional because the module is registered before they all exist (#1516 to #1518): a command or a read that needs a missing one answers `port_not_wired`. */
export interface ProductionPorts {
  readonly lookupItems?: LookupByIds<ItemRecord>;
  readonly lookupVariants?: LookupByIds<ItemVariantRecord>;
  readonly lookupPlaces?: LookupByIds<PlaceRecord>;
  /** By stock key id. A key that holds nothing may be left out, like an unknown one. */
  readonly lookupStock?: LookupByIds<StockRecord>;
  /** Those of the lots named that exist already, whatever is left of them. */
  readonly lookupLots?: (
    tx: AppDatabase,
    lots: readonly LotName[],
  ) => Promise<readonly LotOrigin[]>;
  readonly describeLots?: LookupByIds<LotRecord>;
  /** Whether each of these items is tracked by lot. An item left out is not. */
  readonly itemsTrackedByLot?: (
    tx: AppDatabase,
    itemIds: readonly string[],
  ) => Promise<ReadonlyMap<string, boolean>>;
  readonly lookupHandlingUnits?: LookupByIds<HandlingUnitRecord>;
  /** Every movement that names the document, reversals too. */
  readonly readDocumentMovements?: (
    tx: AppDatabase,
    document: { readonly type: string; readonly id: string },
  ) => Promise<readonly PostedMovement[]>;
  /** The company a branch belongs to; its number series numbers the orders of the branch. */
  readonly companyOfBranch?: (tx: AppDatabase, branchId: string) => Promise<string>;
  /** Today at the branch, as `YYYY-MM-DD`. Read before the transaction starts. */
  readonly businessDateOf?: (branchId: string) => Promise<string>;
  readonly raiseMaterialRequest?: (
    call: CrossModuleCall<RaiseMaterialRequestCommand>,
  ) => Promise<RaiseMaterialRequestResult>;
  /**
   * Locks the request until the transaction ends, so that nobody issues against it meanwhile, and then
   * reads it. Null for an unknown id or a request of another branch.
   */
  readonly holdMaterialRequest?: (
    tx: AppDatabase,
    wanted: { readonly materialRequestId: string; readonly branchId: string },
  ) => Promise<HeldRequest | null>;
  /** Frees the stock it holds too. The host says that production owns the order's request, which nobody else may cancel. */
  readonly cancelMaterialRequest?: (
    call: CrossModuleCall<CancelMaterialRequestCommand>,
  ) => Promise<CancelMaterialRequestResult>;
  /** Closes the request as done and frees the stock it still holds. */
  readonly closeMaterialRequest?: (
    call: CrossModuleCall<CloseMaterialRequestCommand>,
  ) => Promise<CloseMaterialRequestResult>;
  /** What the request holds now, a hold that is used up left out. Read in the caller's transaction, once its stock is locked. */
  readonly readRequestHolds?: (
    tx: AppDatabase,
    wanted: { readonly materialRequestId: string; readonly branchId: string },
  ) => Promise<readonly RequestHold[]>;
  /**
   * Inventory's lock of all the stock a command touches. A command that posts more than once calls it
   * one time, after it holds the request and the order and before the first posting. A handling unit
   * that somebody nests elsewhere at that moment is refused, or ends in a deadlock; both can be sent again.
   */
  readonly lockStockToProduce?: (
    session: Pick<CommandSession<unknown>, 'tx' | 'stamp'>,
    stock: StockToLock,
  ) => Promise<void>;
  /** What the request holds, to its place. It tells this module, which starts the order. */
  readonly issueAgainstRequest?: (
    call: CrossModuleCall<IssueAgainstRequestCommand>,
  ) => Promise<IssueAgainstRequestResult>;
  /** The same, for whole handling units. */
  readonly issueUnitsAgainstRequest?: (
    call: CrossModuleCall<IssueUnitsAgainstRequestCommand>,
  ) => Promise<IssueUnitsAgainstRequestResult>;
  /** From the store to a production place, for no request. */
  readonly issueToProduction?: (
    call: CrossModuleCall<IssueToProductionCommand>,
  ) => Promise<PlaceResult>;
  /** The same, for whole handling units. */
  readonly issueHandlingUnitsToProduction?: (
    call: CrossModuleCall<MoveHandlingUnitsCommand>,
  ) => Promise<MoveHandlingUnitsResult>;
  /** From any place of the branch to another. A packing moves its bulk with it, because an issue takes nothing from a quality place. Inventory judges the decimals of what was typed here, so the host does not say that they were checked. */
  readonly transferStock?: (call: CrossModuleCall<TransferCommand>) => Promise<PlaceResult>;
  /** The same, for whole handling units. */
  readonly transferHandlingUnits?: (
    call: CrossModuleCall<MoveHandlingUnitsCommand>,
  ) => Promise<MoveHandlingUnitsResult>;
  /** The reasons the packs give for a line beyond the recipe. None when no pack has the topic, and then every extra line is refused. */
  readonly extraReasons?: () => readonly ExtraLineReason[];
  /** Inventory's own report: it consumes stock at a production place and brings output in. */
  readonly reportProduction?: (
    call: CrossModuleCall<ProductionReportCommand>,
  ) => Promise<ProductionResult>;
  /** Which of these items must be inspected before their output may be used. */
  readonly itemsToInspect?: (
    tx: AppDatabase,
    itemIds: readonly string[],
  ) => Promise<ReadonlySet<string>>;
  /**
   * What is held of these lots with the reason `awaiting_qc` and is in no open request: after quality
   * asked to adjust a lot, all of it. A report adds it to the inspection it opens. Stock that is held
   * for another reason stays out, or the release of the inspection would free it too. Stock that was
   * moved since its request opened is still in that request.
   */
  readonly uninspectedStockOfLots?: (
    tx: AppDatabase,
    asked: { readonly branchId: string; readonly lots: readonly LotOfOutput[] },
  ) => Promise<readonly UninspectedStock[]>;
  /**
   * What is held of these lots with the reason `awaiting_qc`, in an open request or not. An order is
   * not complete while its own lots have any: `uninspectedStockOfLots` leaves out what is in a request.
   */
  readonly stockAwaitingInspection?: (
    tx: AppDatabase,
    asked: { readonly branchId: string; readonly lots: readonly LotOfOutput[] },
  ) => Promise<readonly UninspectedStock[]>;
  /** Quality's own request. It takes a number of the company. */
  readonly createInspectionRequest?: (
    call: CrossModuleCall<CreateInspectionRequestInput> & { readonly companyId: string },
  ) => Promise<InspectionRequestResult>;
  /** From a production place back to the store. */
  readonly returnFromProduction?: (
    call: CrossModuleCall<ReturnFromProductionCommand>,
  ) => Promise<PlaceResult>;
  /** The same, for whole handling units. */
  readonly returnHandlingUnitsFromProduction?: (
    call: CrossModuleCall<MoveHandlingUnitsCommand>,
  ) => Promise<MoveHandlingUnitsResult>;
  /** Undoes one movement that names the order. It refuses a movement that was reversed already, and stock that is no longer there. */
  readonly reverseDocumentMovement?: (
    call: CrossModuleCall<ReverseDocumentMovementCommand>,
  ) => Promise<MovementResult>;
  /** Those of the stock keys that a movement took stock from, but for reversals and what they undid. */
  readonly stockKeysTakenFrom?: (
    tx: AppDatabase,
    stockKeyIds: readonly string[],
  ) => Promise<ReadonlySet<string>>;
  /** Those of the stock keys that an open inspection request names. */
  readonly stockKeysUnderInspection?: (
    tx: AppDatabase,
    asked: { readonly branchId: string; readonly stockKeyIds: readonly string[] },
  ) => Promise<ReadonlySet<string>>;
  /** Every movement that names the document, oldest first, with its places, lots and handling units. */
  readonly readOrderPostings?: (
    tx: AppDatabase,
    document: { readonly type: string; readonly id: string },
  ) => Promise<readonly OrderPosting[]>;
  /** Null for an unknown request. */
  readonly materialRequestNumber?: (
    tx: AppDatabase,
    materialRequestId: string,
  ) => Promise<string | null>;
}
