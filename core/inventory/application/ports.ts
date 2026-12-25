import type { LifeSpan } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { ResolvedScope } from '@loomtiq/tenancy';
import type { PlaceZonesPack } from '../domain/place-zone';
import type { AllocationPolicyPack } from '../domain/allocation-policy';
import type { StockCountPack } from '../domain/stock-count-pack';
import type { TrackingDefinitions } from '../domain/tracking-pack';

/** What inventory needs from other modules. The host wires each member; inventory imports no peer. */
/** A stock count whose counting finished: it waits for someone to review its variances. */
export interface CountAwaitingReview {
  readonly tenantId: string;
  readonly branchId: string;
  readonly stockCountId: string;
  readonly number: string;
}

/** How many decimals a quantity in one unit may have where it is entered. */
export type EntryDecimals =
  /** The branch is not connected and the tenant's unit list lacks the code: the standard table decides. */
  | { readonly kind: 'not_listed' }
  /** The branch is not connected: the tenant's unit list decides. */
  | { readonly kind: 'unit_list'; readonly decimals: number }
  /** The branch is connected: the smaller of the unit list's and the external system's decimals. */
  | { readonly kind: 'external_system'; readonly decimals: number }
  /** The branch is connected and its external system has no code for the unit: refuse it. */
  | { readonly kind: 'unit_not_mapped' };

/** Units a quantity is entered in, at a branch of the transaction's scope. */
export interface EnteredUnits {
  /** A branch outside it is refused: its connection is hidden and would look like none. */
  readonly scope: ResolvedScope;
  readonly branchId: string;
  readonly unitCodes: readonly string[];
}

/** What a tenant sets about the life a lot must still have (ADR-0038 D4). */
export interface ShelfLifeRules {
  /** Short life at receipt: post once the person confirms the line, or refuse it. */
  readonly receiptShortLife: 'warn' | 'refuse';
  /** The least life left at dispatch, where the item states none of its own. */
  readonly dispatchMinimumLife: LifeSpan | null;
}

/** The rules as they apply at the branch on its business date at that instant. */
export type ReadShelfLifeRules = (
  tx: AppDatabase,
  asked: { readonly tenantId: string; readonly branchId: string; readonly at: Date },
) => Promise<ShelfLifeRules>;

export interface InventoryPorts {
  /**
   * Tells the people who approve counts at the branch that a count waits for review, after the
   * finish commits. Best effort; never on a replay. Without it nobody is told.
   */
  readonly countAwaitingReview?: (count: CountAwaitingReview) => Promise<void>;
  /**
   * Which of the stock keys asked a quality disposition of this branch releases: the disposition
   * exists, releases (all or part) and has a release line for the key. A direct status change out of
   * `awaiting_qc` is refused for every key left out, and for a key that already left a movement with
   * that disposition: quality applies every disposition itself, so with this port no hand release passes.
   * Without it the change only needs a disposition id, as before; quality's own decision never asks.
   */
  readonly confirmRelease?: (
    tx: AppDatabase,
    release: { branchId: string; dispositionId: string; stockKeyIds: readonly string[] },
  ) => Promise<readonly string[]>;
  /** Unit id to unit code, for the ids asked. An unknown id is absent. */
  readonly unitCodes: (
    tx: AppDatabase,
    unitIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  /**
   * The answer for every unit code asked, at one branch (ADR-0012); read once per posting. It is
   * required, so that a host cannot leave the limit out unnoticed.
   */
  readonly entryDecimals: (
    tx: AppDatabase,
    asked: EnteredUnits,
  ) => Promise<ReadonlyMap<string, EntryDecimals>>;
  /** The company a branch belongs to; its number series numbers the branch's documents. */
  readonly companyOfBranch: (tx: AppDatabase, branchId: string) => Promise<string>;
  /**
   * Today's business date at a branch, read inside the caller's transaction. Expiry is judged on it,
   * never on the business date a client sends (ADR-0038 D6). Required, so that a host cannot turn
   * the check off by leaving it out. Ask through
   * `todayAfterDatedLot`. No posting asks yet: #1549 is the first.
   */
  readonly branchToday: (tx: AppDatabase, branchId: string) => Promise<string>;
  /**
   * Absent: short life at receipt is a warning, and a dispatch needs no life beyond today. Not read
   * until #1551.
   */
  readonly shelfLifeRules?: ReadShelfLifeRules;
  /** The edition's attributes and handling-unit types, loaded and checked once at start. */
  readonly trackingDefinitions: () => TrackingDefinitions;
  /** The allocation policies of the edition's pack. Absent: allocation is refused, never guessed. */
  readonly allocationPolicy?: () => AllocationPolicyPack;
  /** The place zones of the edition's pack. Absent: no zone key is known, so a rule can name none. */
  readonly placeZones?: () => PlaceZonesPack;
  /** Each zone's name in English by zone key, resolved by the host from the pack's words. */
  readonly placeZoneLabels?: () => Readonly<Record<string, string>>;
  /** The stock-count limit of the edition's pack. Absent: the code ceiling applies. */
  readonly stockCountRules?: () => StockCountPack;
}
