import type {
  LifeSpan,
  MoveHandlingUnitsResult,
  MovementResult,
  ShipCommand,
  ShipHandlingUnitsCommand,
  StockLine,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { ResolvedScope } from '@loomtiq/tenancy';
import type { CommandSession, WriteStamp } from '@loomtiq/write';

/** A command of another module, run inside this command's transaction. */
export interface CrossModuleCall<TCommand> {
  readonly executeNested: CommandSession<unknown>['executeNested'];
  readonly branchId: string;
  /** The branch's company; the host's nested inventory adapter needs it for numbering. */
  readonly companyId: string;
  readonly command: TCommand;
}

/** A stock line with the branch its stock key belongs to, as the owner of stock reports it. */
export type StockLineFacts = StockLine & { readonly branchId: string };

/** The place a unit's whole tree sits in. */
export interface UnitPlaceFacts {
  readonly id: string;
  readonly code: string;
}

/** One stock key in a unit's tree. Quantities are in the item's base unit. */
export interface UnitContentFacts {
  readonly stockKeyId: string;
  readonly status: string;
  readonly onHand: string;
  readonly reserved: string;
}

/**
 * What a handling unit is, where it sits and what its whole tree holds. Only the fields shipping
 * reads: the owner of stock reports more, and the host passes its result straight through.
 */
export interface HandlingUnitFacts {
  readonly id: string;
  readonly code: string;
  readonly typeKey: string;
  readonly branchId: string;
  readonly parentId: string | null;
  /** Null when the unit holds nothing. */
  readonly place: UnitPlaceFacts | null;
  /** The tree's non-zero stock keys. */
  readonly contents: readonly UnitContentFacts[];
}

/**
 * How many decimals a loose quantity may have. Not listed: the standard unit table decides. Not
 * mapped: the branch's external system has no code for the unit, so the line is refused.
 */
export type EntryDecimals =
  | { readonly kind: 'unit_list' | 'external_system'; readonly decimals: number }
  | { readonly kind: 'not_listed' | 'unit_not_mapped' };

/** Until when a stock key's lot may be used, and the least life its item needs at dispatch. */
export interface StockLifeFacts {
  /** Null when the stock has no lot. */
  readonly lotCode: string | null;
  /** The last day the lot may be used; null when it has none. */
  readonly expiryDate: string | null;
  /** The item's own minimum; null leaves the tenant's to decide. */
  readonly dispatchMinimumLife: LifeSpan | null;
}

/** The host wires each port to the module that owns the data. Shipping imports no peer module. */
export interface ShippingPorts {
  readonly companyOfBranch: (tx: AppDatabase, branchId: string) => Promise<string>;
  /** Runs under the caller's row-level security; a key with no on-hand is absent. */
  readonly describeStockLines: (
    tx: AppDatabase,
    stockKeyIds: readonly string[],
  ) => Promise<readonly StockLineFacts[]>;
  /** An id that is not a unit of the caller's tenant is absent. */
  readonly describeHandlingUnits: (
    tx: AppDatabase,
    unitIds: readonly string[],
  ) => Promise<ReadonlyMap<string, HandlingUnitFacts>>;
  /** The life of every stock key asked. Required, so that a host cannot turn the check off unnoticed. */
  readonly describeStockLife: (
    tx: AppDatabase,
    stockKeyIds: readonly string[],
  ) => Promise<ReadonlyMap<string, StockLifeFacts>>;
  /** The least life the tenant wants a lot to have left when it leaves the branch; null for none. */
  readonly dispatchMinimumLife: (
    tx: AppDatabase,
    asked: { readonly tenantId: string; readonly branchId: string; readonly at: Date },
  ) => Promise<LifeSpan | null>;
  /**
   * The answer for every unit code asked, at one branch of the scope (ADR-0012); read once per create.
   * It is required, so that a host cannot leave the limit out unnoticed.
   */
  readonly entryDecimals: (
    tx: AppDatabase,
    asked: {
      readonly scope: ResolvedScope;
      readonly branchId: string;
      readonly unitCodes: readonly string[];
    },
  ) => Promise<ReadonlyMap<string, EntryDecimals>>;
  /**
   * Locks the units and the stock keys of a dispatch that posts twice, before its first posting. A
   * second posting that locked its own stock could deadlock with someone moving the same stock.
   */
  readonly lockStockToShip: (
    session: { readonly tx: AppDatabase; readonly stamp: WriteStamp },
    stock: {
      readonly branchId: string;
      readonly stockKeyIds: readonly string[];
      readonly handlingUnitIds: readonly string[];
    },
  ) => Promise<void>;
  /** Takes loose stock out to the customer, inside the caller's transaction. */
  readonly shipStock: (call: CrossModuleCall<ShipCommand>) => Promise<MovementResult>;
  /** Takes whole units out to the customer, inside the caller's transaction. */
  readonly shipUnits: (
    call: CrossModuleCall<ShipHandlingUnitsCommand>,
  ) => Promise<MoveHandlingUnitsResult>;
}
