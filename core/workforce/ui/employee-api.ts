import type {
  EmployeeData,
  EmployeeListData,
  EmployeeOptions,
  EmployeeStatus,
  FnfStatus,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export interface EmployeeListRequest {
  status: EmployeeStatus;
  search: string;
  page: number;
  pageSize: 25 | 50 | 100;
  sortField: 'code' | 'fullName' | 'designation';
  sortDirection: 'asc' | 'desc';
  fnfStatus?: FnfStatus;
  accessRequested?: boolean;
  companyId?: string;
  homeBranchId?: string;
}

export type EmployeeLoadResult = { ok: true; data: EmployeeData | null } | { ok: false };
export type EmployeeWriteResult =
  { ok: true; data: EmployeeData } | { ok: false; failure: WriteFailureBody };

/** The employee screens talk to this port. HTTP and the sample store both fit. */
export interface EmployeeApi {
  list(query: EmployeeListRequest): EmployeeListData | Promise<EmployeeListData>;
  options(): EmployeeOptions | Promise<EmployeeOptions>;
  get(code: string): EmployeeLoadResult | Promise<EmployeeLoadResult>;
  create(body: unknown): EmployeeWriteResult | Promise<EmployeeWriteResult>;
  update(code: string, body: unknown): EmployeeWriteResult | Promise<EmployeeWriteResult>;
  setStatus(code: string, body: unknown): EmployeeWriteResult | Promise<EmployeeWriteResult>;
  recordSeparation(code: string, body: unknown): EmployeeWriteResult | Promise<EmployeeWriteResult>;
  updateSeparation(code: string, body: unknown): EmployeeWriteResult | Promise<EmployeeWriteResult>;
  approveSeparation(
    code: string,
    body: unknown,
  ): EmployeeWriteResult | Promise<EmployeeWriteResult>;
  settleFnf(code: string, body: unknown): EmployeeWriteResult | Promise<EmployeeWriteResult>;
  requestAccess(code: string, body: unknown): EmployeeWriteResult | Promise<EmployeeWriteResult>;
  cancelAccessRequest(
    code: string,
    body: unknown,
  ): EmployeeWriteResult | Promise<EmployeeWriteResult>;
}
