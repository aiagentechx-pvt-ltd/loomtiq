import type { CompanyData, CompanyListData, CompanyWhereUsedData } from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export interface CompanyListRequest {
  status: 'active' | 'inactive';
  search: string;
  page: number;
  pageSize: 25 | 50 | 100;
  sortField: 'code' | 'name' | 'registeredName' | 'activeBranches' | 'activeWarehouses';
  sortDirection: 'asc' | 'desc';
}

export type CompanyLoadResult = { ok: true; data: CompanyData | null } | { ok: false };
export type CompanyWriteResult =
  { ok: true; data: CompanyData } | { ok: false; failure: WriteFailureBody };

/** The company screens talk to this port. HTTP and the sample store both fit. */
export interface CompanyApi {
  list(query: CompanyListRequest): CompanyListData | Promise<CompanyListData>;
  get(code: string): CompanyLoadResult | Promise<CompanyLoadResult>;
  create(body: unknown): CompanyWriteResult | Promise<CompanyWriteResult>;
  update(code: string, body: unknown): CompanyWriteResult | Promise<CompanyWriteResult>;
  setStatus(code: string, body: unknown): CompanyWriteResult | Promise<CompanyWriteResult>;
  whereUsed(code: string): CompanyWhereUsedData | Promise<CompanyWhereUsedData>;
}
