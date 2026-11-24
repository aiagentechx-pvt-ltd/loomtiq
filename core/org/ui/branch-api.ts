import type { BranchData, BranchListData, BranchCompanyOption } from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export interface BranchListRequest {
  status: 'active' | 'inactive';
  search: string;
  page: number;
  pageSize: 25 | 50 | 100;
  sortField: 'code' | 'name' | 'company' | 'timeZone' | 'registeredName';
  sortDirection: 'asc' | 'desc';
  companyId?: string;
}

export type BranchLoadResult = { ok: true; data: BranchData | null } | { ok: false };
export type BranchWriteResult =
  { ok: true; data: BranchData } | { ok: false; failure: WriteFailureBody };

/** The branch screens talk to this port. HTTP and the sample store both fit. */
export interface BranchApi {
  list(query: BranchListRequest): BranchListData | Promise<BranchListData>;
  companyOptions(): readonly BranchCompanyOption[] | Promise<readonly BranchCompanyOption[]>;
  get(code: string): BranchLoadResult | Promise<BranchLoadResult>;
  create(body: unknown): BranchWriteResult | Promise<BranchWriteResult>;
  update(code: string, body: unknown): BranchWriteResult | Promise<BranchWriteResult>;
  setStatus(code: string, body: unknown): BranchWriteResult | Promise<BranchWriteResult>;
  move(code: string, body: unknown): BranchWriteResult | Promise<BranchWriteResult>;
}
