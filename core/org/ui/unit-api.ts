import type {
  CostCentreData,
  UnitDetailData,
  UnitNode,
  UnitParentOptions,
  UnitTreeData,
  ParentOptionLevel,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type UnitWriteResult =
  { ok: true; data: UnitNode } | { ok: false; failure: WriteFailureBody };

export type BranchCreateResult =
  { ok: true; data: { id: string; name: string } } | { ok: false; failure: WriteFailureBody };

/** What narrows and pages the parent options. */
export interface ParentOptionsPage {
  companyId?: string;
  search?: string;
  pageSize?: number;
  pageToken?: string;
}

/** The hierarchy screens talk to this port. HTTP and a test double both fit. */
export interface UnitApi {
  tree(query: { asOf: string; includeInactive: boolean }): Promise<UnitTreeData>;
  detail(id: string, asOf: string): Promise<UnitDetailData | null>;
  parentOptions(
    level: ParentOptionLevel,
    asOf: string,
    page?: ParentOptionsPage,
  ): Promise<UnitParentOptions>;
  costCentres(unitId: string, asOf: string): Promise<readonly CostCentreData[]>;
  /** Division, region zone, region and zone. */
  create(body: unknown): Promise<UnitWriteResult>;
  /** A branch goes through the branch route, with its keys and code rules. */
  createBranch(body: unknown): Promise<BranchCreateResult>;
  move(id: string, body: unknown): Promise<UnitWriteResult>;
  setInactive(id: string, body: unknown): Promise<UnitWriteResult>;
}
