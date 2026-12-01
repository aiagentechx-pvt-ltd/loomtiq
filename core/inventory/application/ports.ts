import type { AppDatabase } from '@loomtiq/db';

/** What inventory needs from other modules. The host wires each member; inventory imports no peer. */
export interface InventoryPorts {
  /** Unit id to unit code, for the ids asked. An unknown id is absent. */
  readonly unitCodes: (
    tx: AppDatabase,
    unitIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
}
