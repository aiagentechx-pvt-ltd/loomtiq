import type { AppDatabase } from '@loomtiq/db';
import type { TrackingDefinitions } from '../domain/tracking-pack';

/** What inventory needs from other modules. The host wires each member; inventory imports no peer. */
export interface InventoryPorts {
  /** Unit id to unit code, for the ids asked. An unknown id is absent. */
  readonly unitCodes: (
    tx: AppDatabase,
    unitIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  /** The edition's attributes and handling-unit types, loaded and checked once at start. */
  readonly trackingDefinitions: () => TrackingDefinitions;
}
