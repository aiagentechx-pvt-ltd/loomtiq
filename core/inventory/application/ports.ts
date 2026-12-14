import type { AppDatabase } from '@loomtiq/db';
import type { AllocationPolicyPack } from '../domain/allocation-policy';
import type { StockCountPack } from '../domain/stock-count-pack';
import type { TrackingDefinitions } from '../domain/tracking-pack';

/** What inventory needs from other modules. The host wires each member; inventory imports no peer. */
export interface InventoryPorts {
  /** Unit id to unit code, for the ids asked. An unknown id is absent. */
  readonly unitCodes: (
    tx: AppDatabase,
    unitIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  /** The company a branch belongs to; its number series numbers the branch's documents. */
  readonly companyOfBranch: (tx: AppDatabase, branchId: string) => Promise<string>;
  /** The edition's attributes and handling-unit types, loaded and checked once at start. */
  readonly trackingDefinitions: () => TrackingDefinitions;
  /** The allocation policies of the edition's pack. Absent: allocation is refused, never guessed. */
  readonly allocationPolicy?: () => AllocationPolicyPack;
  /** The stock-count limit of the edition's pack. Absent: the code ceiling applies. */
  readonly stockCountRules?: () => StockCountPack;
}
