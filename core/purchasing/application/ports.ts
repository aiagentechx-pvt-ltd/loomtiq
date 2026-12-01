import type {
  CreateInspectionRequestInput,
  InspectionRequestResult,
  ReceiveCommand,
  ReceiveResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import type { CommandSession } from '@loomtiq/write';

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

/** A command of another module, run inside this command's transaction. */
export interface CrossModuleCall<TCommand> {
  readonly executeNested: CommandSession<unknown>['executeNested'];
  readonly branchId: string;
  /** The branch's company; the host's nested quality adapter needs it for numbering. */
  readonly companyId: string;
  readonly command: TCommand;
}

/** The host wires each port to the module that owns the data. Purchasing imports no peer module. */
export interface PurchasingPorts {
  readonly lookupItems: Lookup<NamedRecord>;
  readonly lookupSuppliers: Lookup<NamedRecord>;
  readonly lookupLocations: Lookup<{ readonly id: string; readonly code: string }>;
  /** The company a branch belongs to, for number allocation. */
  readonly companyOfBranch: (auth: VerifiedAuthContext, branchId: string) => Promise<string>;
  readonly receiveStock: (call: CrossModuleCall<ReceiveCommand>) => Promise<ReceiveResult>;
  readonly createInspectionRequest: (
    call: CrossModuleCall<CreateInspectionRequestInput>,
  ) => Promise<InspectionRequestResult>;
}
