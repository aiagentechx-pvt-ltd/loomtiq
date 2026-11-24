import type {
  CostCentreData,
  CostCentreListData,
  CostCentreListQuery,
  UnitNode,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type CostCentreWriteResult =
  { ok: true; data: CostCentreData } | { ok: false; failure: WriteFailureBody };

/** The cost-centre screen talks to this port. HTTP and a test double both fit. */
export interface CostCentreApi {
  list(query: Partial<CostCentreListQuery> & { asOf: string }): Promise<CostCentreListData>;
  get(id: string, asOf: string): Promise<CostCentreData | null>;
  /** Active units a cost centre can be mapped to, for the mapping picker. */
  units(asOf: string): Promise<readonly UnitNode[]>;
  create(body: unknown): Promise<CostCentreWriteResult>;
  update(id: string, body: unknown): Promise<CostCentreWriteResult>;
}
