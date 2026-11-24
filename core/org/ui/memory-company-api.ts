import {
  createCompanySchema,
  companyAlreadyExists,
  companyDeactivateBlocked,
  companyLegalCompany,
  companySchema,
  setCompanyActiveSchema,
  updateCompanySchema,
  type CompanyData,
  type CompanyWhereUsedData,
  type CompanyWhereUsedItem,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type {
  CompanyApi,
  CompanyListRequest,
  CompanyLoadResult,
  CompanyWriteResult,
} from './company-api';

/** In-memory companies for the screen tests. Codes collide ignoring case. */
export class MemoryCompanyApi implements CompanyApi {
  private readonly rows: CompanyData[];
  private readonly used = new Map<string, readonly CompanyWhereUsedItem[]>();

  constructor(
    rows: readonly CompanyData[] = [],
    used: Readonly<Record<string, readonly CompanyWhereUsedItem[]>> = {},
  ) {
    this.rows = rows.map((row) => ({ ...row }));
    for (const [code, items] of Object.entries(used)) {
      this.used.set(code.toLowerCase(), items);
    }
  }

  list(query: CompanyListRequest) {
    const search = query.search.trim().toLowerCase();
    const matched = this.rows.filter((row) => {
      if (search.length === 0) {
        return true;
      }
      return (
        row.code.toLowerCase().includes(search) ||
        row.name.toLowerCase().includes(search) ||
        row.registeredName.toLowerCase().includes(search)
      );
    });
    const activeCount = matched.filter((row) => row.active).length;
    const inactiveCount = matched.length - activeCount;
    const visible = matched
      .filter((row) => row.active === (query.status === 'active'))
      .sort((left, right) => compare(left, right, query));
    const start = (query.page - 1) * query.pageSize;
    return {
      rows: visible.slice(start, start + query.pageSize),
      total: visible.length,
      activeCount,
      inactiveCount,
    };
  }

  get(code: string): CompanyLoadResult {
    const row = this.find(code);
    return { ok: true, data: row ? { ...row } : null };
  }

  create(body: unknown): CompanyWriteResult {
    const parsed = createCompanySchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, failure: invalid(parsed.error.issues) };
    }
    if (this.find(parsed.data.code)) {
      return { ok: false, failure: exists() };
    }
    const legal = companyLegalCompany(parsed.data);
    const row = companySchema.parse({
      id: `0199b2a0-7c31-7abc-8def-${String(this.rows.length + 1).padStart(12, '0')}`,
      code: parsed.data.code,
      name: parsed.data.name,
      active: true,
      registeredName: legal.registeredName,
      registrationNo: legal.registrationNo,
      taxNo: legal.taxNo,
      registeredAddress: legal.registeredAddress,
      legalCompany: legal,
      activeBranchCount: 0,
      activeWarehouseCount: 0,
      version: 1,
      createdAt: '2026-10-26T03:44:00.000Z',
      createdBy: 'dev@example.com',
      updatedAt: '2026-10-26T03:44:00.000Z',
      updatedBy: 'dev@example.com',
    });
    this.rows.push(row);
    return { ok: true, data: { ...row } };
  }

  update(code: string, body: unknown): CompanyWriteResult {
    const parsed = updateCompanySchema.safeParse(body);
    const current = this.find(code);
    if (!current) {
      return { ok: false, failure: { code: 'WRITE-002', message: 'The record was not found.' } };
    }
    if (!parsed.success) {
      return { ok: false, failure: invalid(parsed.error.issues) };
    }
    if (parsed.data.version !== current.version) {
      return {
        ok: false,
        failure: {
          code: 'WRITE-003',
          message: 'Your save was not applied.',
          conflict: {
            version: current.version,
            changedBy: { type: 'user', displayName: current.updatedBy },
            changedAt: current.updatedAt,
            server: { ...current },
          },
        },
      };
    }
    const legal = companyLegalCompany(parsed.data);
    const next = companySchema.parse({
      ...current,
      name: parsed.data.name,
      registeredName: legal.registeredName,
      registrationNo: legal.registrationNo,
      taxNo: legal.taxNo,
      registeredAddress: legal.registeredAddress,
      legalCompany: legal,
      version: current.version + 1,
      updatedAt: '2026-10-26T04:00:00.000Z',
      updatedBy: 'dev@example.com',
    });
    this.replace(next);
    return { ok: true, data: { ...next } };
  }

  setStatus(code: string, body: unknown): CompanyWriteResult {
    const parsed = setCompanyActiveSchema.safeParse(body);
    const current = this.find(code);
    if (!current || !parsed.success) {
      return { ok: false, failure: { code: 'WRITE-002', message: 'The record was not found.' } };
    }
    if (parsed.data.version !== current.version) {
      return {
        ok: false,
        failure: {
          code: 'WRITE-003',
          message: 'Your save was not applied.',
          conflict: {
            version: current.version,
            changedBy: { type: 'user', displayName: current.updatedBy },
            changedAt: current.updatedAt,
            server: { ...current },
          },
        },
      };
    }
    if (!parsed.data.active && this.whereUsed(code).blocked) {
      return {
        ok: false,
        failure: { code: 'WRITE-001', message: companyDeactivateBlocked(current.name) },
      };
    }
    const next = { ...current, active: parsed.data.active, version: current.version + 1 };
    this.replace(next);
    return { ok: true, data: { ...next } };
  }

  whereUsed(code: string): CompanyWhereUsedData {
    const row = this.find(code);
    const items = row ? (this.used.get(row.code.toLowerCase()) ?? []) : [];
    return { items: [...items], blocked: items.length > 0 };
  }

  private find(code: string): CompanyData | undefined {
    return this.rows.find((row) => row.code.toLowerCase() === code.toLowerCase());
  }

  private replace(next: CompanyData): void {
    const index = this.rows.findIndex((row) => row.id === next.id);
    if (index >= 0) {
      this.rows[index] = next;
    }
  }
}

function exists(): WriteFailureBody {
  return {
    code: 'WRITE-001',
    message: companyAlreadyExists,
    fields: [{ field: 'code', message: companyAlreadyExists }],
  };
}

function invalid(issues: readonly { path: PropertyKey[]; message: string }[]): WriteFailureBody {
  return {
    code: 'WRITE-001',
    message: 'The request is not valid.',
    fields: issues.map((issue) => ({
      field: String(issue.path[0] ?? 'body'),
      message: issue.message,
    })),
  };
}

function compare(left: CompanyData, right: CompanyData, query: CompanyListRequest): number {
  const direction = query.sortDirection === 'desc' ? -1 : 1;
  const field = query.sortField;
  const a =
    field === 'activeBranches'
      ? left.activeBranchCount
      : field === 'activeWarehouses'
        ? left.activeWarehouseCount
        : field === 'registeredName'
          ? left.registeredName
          : field === 'name'
            ? left.name
            : left.code;
  const b =
    field === 'activeBranches'
      ? right.activeBranchCount
      : field === 'activeWarehouses'
        ? right.activeWarehouseCount
        : field === 'registeredName'
          ? right.registeredName
          : field === 'name'
            ? right.name
            : right.code;
  if (a < b) {
    return -1 * direction;
  }
  if (a > b) {
    return 1 * direction;
  }
  return left.code < right.code ? -1 : left.code > right.code ? 1 : 0;
}
