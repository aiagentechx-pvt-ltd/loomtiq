import type { AppDatabase } from '@loomtiq/db';

/** What another module's lookup returns for one id. */
export interface NamedRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
}

/** The host wires each port to the module that owns the data. Purchasing imports no peer module. */
export interface PurchasingPorts {
}
