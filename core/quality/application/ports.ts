import type {
  ChangeStatusCommand,
  InspectionSetup,
  InspectionStandard,
  ReceivingFinding,
  SamplingNumbers,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { Quantity } from '@loomtiq/quantity';
import type { CommandSession, WriteStamp } from '@loomtiq/write';
import type { ScoringLimits, ScoringParameters } from '../domain/scoring/method';
import type { ScoringRegistry } from '../domain/scoring/registry';
import type { SupplierScorecard } from '../domain/scorecard/supplier-score';

/** A master record the request names. Quality never imports master-data; the host looks it up. */
export interface NamedRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
}

/** An item, with the class that a report groups it by. */
export interface ItemRecord extends NamedRecord {
  /** Left out by a host that knows no classes; null for an item without one. */
  readonly itemClass?: string | null;
}

/** A variant of an item, as the host looks it up in master data. */
export interface ItemVariantRecord {
  readonly id: string;
  readonly itemId: string;
  readonly code: string;
  readonly label: string;
  readonly active: boolean;
}

/** The call another module's command needs: the host runs it inside this transaction. */
export interface NestedCall {
  readonly executeNested: CommandSession<unknown>['executeNested'];
  readonly branchId: string;
  readonly command: unknown;
}

/** A characteristic whose measurement is written to an inventory attribute (ADR-0026 decision 7). */
export interface AttributeLink {
  readonly characteristicCode: string;
  readonly attributeCode: string;
}

/** What an inspection measured on the stock of one stock key, each value as it was entered. */
export interface MeasuredSubject {
  /** The same on a retry of the decision. */
  readonly commandId: string;
  readonly stockKeyId: string;
  readonly values: readonly {
    readonly attributeCode: string;
    readonly value: string;
    readonly unit: string;
  }[];
}

/** The measured values of one decision; the host writes them inside its transaction. */
export interface MeasuredAttributesCall {
  readonly executeNested: CommandSession<unknown>['executeNested'];
  readonly branchId: string;
  readonly subjects: readonly MeasuredSubject[];
}

/** A stock key a decision or a move took stock from, with what other open requests wait for on it. */
export interface MovedStockKey {
  readonly stockKeyId: string;
  readonly moved: readonly Quantity[];
  readonly waiting: readonly Quantity[];
}

/** A stock key whose stock on hold differs from what its requests cover, both in the item's base unit. */
export interface MismatchedStockKey {
  readonly stockKeyId: string;
  /** On hand before this transaction's movement. */
  readonly held: Quantity;
  /** Moved, plus what the other open requests still wait for. */
  readonly covered: Quantity;
}

/** The place a stock key sits in, as the host reads it from inventory. */
export interface StockPlace {
  readonly locationId: string;
  readonly code: string;
  readonly name: string;
  readonly locationType: string;
}

/** A new inspection request, once its command (or the confirm that made it) has committed. */
export interface InspectionRequested {
  readonly tenantId: string;
  readonly branchId: string;
  readonly requestId: string;
  readonly number: string;
}

export interface QualityPorts {
  /**
   * Tells the inspectors of the branch about a new request, after the outermost command commits
   * (a request made by a goods-receipt confirm waits for the confirm). Best effort; never on a
   * replay. Without it nobody is told.
   */
  readonly inspectionRequested?: (request: InspectionRequested) => Promise<void>;
  /** The people who can take a request of this branch, by name. Without it, the list is empty. */
  readonly listAssignees?: (
    tx: AppDatabase,
    branchId: string,
  ) => Promise<readonly { id: string; name: string }[]>;
  /**
   * How many days back the worklist summary takes first decisions for the median turnaround.
   * Without it, the summary cannot be read.
   */
  readonly turnaroundWindowDays?: (branchId: string) => Promise<number>;
  /**
   * The display names of these people who may take a request: holders of `quality.inspection.save`
   * at the branch. An unknown id, or a person without that right, is left out. Without it, a request
   * cannot be given to anyone.
   */
  readonly lookupPeople?: (
    tx: AppDatabase,
    branchId: string,
    personIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  /**
   * The names of the people requests are given to, whatever they may do now. Without it, the
   * worklist shows an assignee by id.
   */
  readonly namePeople?: (
    tx: AppDatabase,
    personIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  readonly lookupItems: (
    tx: AppDatabase,
    itemIds: readonly string[],
  ) => Promise<ReadonlyMap<string, ItemRecord>>;
  readonly lookupSuppliers: (
    tx: AppDatabase,
    supplierIds: readonly string[],
  ) => Promise<ReadonlyMap<string, NamedRecord>>;
  /**
   * The variants with these ids; an unknown id is left out. Without it, creating a request that
   * names a variant throws, and the worklist shows a stored variant by its id.
   */
  readonly lookupVariants?: (
    tx: AppDatabase,
    variantIds: readonly string[],
  ) => Promise<ReadonlyMap<string, ItemVariantRecord>>;
  /** The type of the location a stock key sits in; null when the key is unknown. Runs in the command's transaction. */
  readonly lookupStockLocationType: (tx: AppDatabase, stockKeyId: string) => Promise<string | null>;
  /** Changes a stock status through inventory (QA-T03). */
  readonly changeStockStatus: (call: NestedCall) => Promise<unknown>;
  /**
   * Locks the stock of several status changes before the first of them. A later one that locked its
   * own stock could deadlock with someone moving the same stock.
   */
  readonly lockStockToReject: (
    session: { readonly tx: AppDatabase; readonly stamp: WriteStamp },
    branchId: string,
    lines: ChangeStatusCommand['lines'],
  ) => Promise<void>;
  /**
   * Of the stock keys a decision or a move to inspection just took stock from, those that still
   * hold more than the other open requests wait for. Runs in its transaction, after the movement.
   */
  readonly findUncoveredStock: (
    tx: AppDatabase,
    branchId: string,
    movedKeys: readonly MovedStockKey[],
  ) => Promise<readonly MismatchedStockKey[]>;
  /**
   * Of the same stock keys, those left with less than the other open requests wait for. Runs in the
   * same transaction, after the movement.
   */
  readonly findShortStock: (
    tx: AppDatabase,
    branchId: string,
    movedKeys: readonly MovedStockKey[],
  ) => Promise<readonly MismatchedStockKey[]>;
  /**
   * Moves stock through inventory's transfer (INS-T05). Without it, moving a lot to an inspection
   * place is a wiring mistake.
   */
  readonly transferStock?: (call: NestedCall) => Promise<unknown>;
  /**
   * Where each stock key sits now, for the worklist. Keys inventory does not know are left out of
   * the map. Without the port, the worklist rows carry no place.
   */
  readonly lookupStockPlaces?: (
    tx: AppDatabase,
    stockKeyIds: readonly string[],
  ) => Promise<ReadonlyMap<string, StockPlace>>;
  /** The company a branch belongs to, for numbering (QA-T03's controller). */
  readonly companyOfBranch: (tx: AppDatabase, branchId: string) => Promise<string>;
  /**
   * The receiving findings of the source document line a request was made from. The host decides
   * which source documents it answers for; without it, a request shows no findings.
   */
  readonly receivingFindings?: (
    tx: AppDatabase,
    source: { module: string; type: string; id: string; lineId: string },
  ) => Promise<readonly ReceivingFinding[]>;
  /**
   * The standards the pack lists, with the words resolved, each with the parameters its scoring
   * method judges by and the characteristics it links to inventory attributes. Without it, no
   * standard can be chosen.
   */
  readonly standards?: () => readonly {
    readonly standard: InspectionStandard;
    readonly parameters: ScoringParameters;
    readonly attributeLinks?: readonly AttributeLink[];
  }[];
  /**
   * Writes what an inspection measured to the inspected stock, once per decision (once per rejected
   * request when a whole receipt is rejected), after the stock moved. The host chooses the lot or
   * handling unit. Without it, no measurement is written.
   */
  readonly recordMeasuredAttributes?: (
    tx: AppDatabase,
    call: MeasuredAttributesCall,
  ) => Promise<void>;
  /**
   * The limits the tenant set for a standard, as they apply at the branch on its business date. Runs
   * in the command that starts an inspection. Without it, or for a limit left out, the pack's stands.
   */
  readonly tenantLimits?: (
    tx: AppDatabase,
    scope: { tenantId: string; branchId: string; standardCode: string; at: Date },
  ) => Promise<ScoringLimits>;
  /**
   * The numbers the tenant set for a standard's sampling plan, as they apply at the branch on its
   * business date. Runs in the command that starts an inspection. Without it, or for a number left
   * out, the pack's stands.
   */
  readonly tenantSampling?: (
    tx: AppDatabase,
    scope: { tenantId: string; branchId: string; standardCode: string; at: Date },
  ) => Promise<SamplingNumbers>;
  /**
   * The severity classes, zones and defects the pack lists, with the words resolved, and why a unit
   * may be taken out of a sample. A catalogue that gives no reasons allows no removal.
   */
  readonly defectCatalogue?: () => Pick<InspectionSetup, 'severityClasses' | 'zones' | 'defects'> &
    Partial<Pick<InspectionSetup, 'unitRemovalReasons'>>;
  /**
   * How the pack scores suppliers, with the words of its grades resolved. Without it, or when the
   * pack has no scorecard, no supplier has a score.
   */
  readonly scorecard?: () => SupplierScorecard | undefined;
  /** The scoring methods the host registered. Without it, nothing can be scored. */
  readonly scoringMethods?: ScoringRegistry;
}
