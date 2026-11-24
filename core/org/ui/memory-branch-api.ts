import {
  createBranchSchema,
  branchAlreadyExists,
  branchLegalCompany,
  branchMoveSameCompany,
  branchSchema,
  setBranchActiveSchema,
  updateBranchSchema,
  type BranchData,
  type BranchCompanyOption,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type {
  BranchApi,
  BranchListRequest,
  BranchLoadResult,
  BranchWriteResult,
} from './branch-api';

/** In-memory branches for the screen tests. Codes collide ignoring case. */
export class MemoryBranchApi implements BranchApi {
  private readonly rows: BranchData[];
  private readonly companies: BranchCompanyOption[];

  constructor(rows: readonly BranchData[] = [], companies: readonly BranchCompanyOption[] = []) {
    this.rows = rows.map((row) => ({ ...row }));
    this.companies = companies.map((row) => ({ ...row }));
  }

  companyOptions(): readonly BranchCompanyOption[] {
    return this.companies.map((row) => ({ ...row }));
  }

  list(query: BranchListRequest) {
    const search = query.search.trim().toLowerCase();
    const matched = this.rows.filter((row) => {
      if (query.companyId && row.companyId !== query.companyId) {
        return false;
      }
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

  get(code: string): BranchLoadResult {
    const row = this.find(code);
    return { ok: true, data: row ? { ...row } : null };
  }

  create(body: unknown): BranchWriteResult {
    const parsed = createBranchSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, failure: invalid(parsed.error.issues) };
    }
    if (this.find(parsed.data.code)) {
      return { ok: false, failure: exists() };
    }
    const owner = this.companies.find((item) => item.id === parsed.data.companyId);
    if (!owner) {
      return { ok: false, failure: { code: 'WRITE-002', message: 'The record was not found.' } };
    }
    const legal = branchLegalCompany(parsed.data);
    const row = branchSchema.parse({
      id: `0199b2a0-7c31-7abc-8def-${String(this.rows.length + 1).padStart(12, '0')}`,
      code: parsed.data.code,
      name: parsed.data.name,
      active: true,
      companyId: owner.id,
      companyCode: owner.code,
      companyName: owner.name,
      address: parsed.data.address,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      timeZone: parsed.data.timeZone,
      registeredName: legal.registeredName,
      registrationNo: legal.registrationNo,
      taxNo: legal.taxNo,
      registeredAddress: legal.registeredAddress,
      exportCode: legal.exportCode,
      customsCode: legal.customsCode,
      legalCompany: legal,
      version: 1,
      createdAt: '2026-10-26T03:44:00.000Z',
      createdBy: 'dev@example.com',
      updatedAt: '2026-10-26T03:44:00.000Z',
      updatedBy: 'dev@example.com',
    });
    this.rows.push(row);
    return { ok: true, data: { ...row } };
  }

  update(code: string, body: unknown): BranchWriteResult {
    const parsed = updateBranchSchema.safeParse(body);
    const current = this.find(code);
    if (!current) {
      return { ok: false, failure: { code: 'WRITE-002', message: 'The record was not found.' } };
    }
    if (!parsed.success) {
      return { ok: false, failure: invalid(parsed.error.issues) };
    }
    if (parsed.data.version !== current.version) {
      return { ok: false, failure: conflict(current) };
    }
    const legal = branchLegalCompany(parsed.data);
    const next = branchSchema.parse({
      ...current,
      name: parsed.data.name,
      address: parsed.data.address,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      timeZone: parsed.data.timeZone,
      registeredName: legal.registeredName,
      registrationNo: legal.registrationNo,
      taxNo: legal.taxNo,
      registeredAddress: legal.registeredAddress,
      exportCode: legal.exportCode,
      customsCode: legal.customsCode,
      legalCompany: legal,
      version: current.version + 1,
      updatedAt: '2026-10-26T04:00:00.000Z',
      updatedBy: 'dev@example.com',
    });
    this.replace(next);
    return { ok: true, data: { ...next } };
  }

  setStatus(code: string, body: unknown): BranchWriteResult {
    const parsed = setBranchActiveSchema.safeParse(body);
    const current = this.find(code);
    if (!current || !parsed.success) {
      return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
    }
    if (parsed.data.version !== current.version) {
      return { ok: false, failure: conflict(current) };
    }
    const next = { ...current, active: parsed.data.active, version: current.version + 1 };
    this.replace(next);
    return { ok: true, data: { ...next } };
  }

  move(code: string, body: unknown): BranchWriteResult {
    const current = this.find(code);
    const record =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const companyId = typeof record.companyId === 'string' ? record.companyId : '';
    const version = record.version;
    if (!current || typeof version !== 'number') {
      return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
    }
    if (version !== current.version) {
      return { ok: false, failure: conflict(current) };
    }
    if (companyId === current.companyId) {
      return {
        ok: false,
        failure: {
          code: 'WRITE-001',
          message: branchMoveSameCompany,
          fields: [{ field: 'companyId', message: branchMoveSameCompany }],
        },
      };
    }
    const owner = this.companies.find((item) => item.id === companyId);
    if (!owner) {
      return { ok: false, failure: { code: 'WRITE-002', message: 'The record was not found.' } };
    }
    const next = {
      ...current,
      companyId: owner.id,
      companyCode: owner.code,
      companyName: owner.name,
      version: current.version + 1,
    };
    this.replace(next);
    return { ok: true, data: { ...next } };
  }

  private find(code: string): BranchData | undefined {
    return this.rows.find((row) => row.code.toLowerCase() === code.toLowerCase());
  }

  private replace(next: BranchData): void {
    const index = this.rows.findIndex((row) => row.id === next.id);
    if (index >= 0) {
      this.rows[index] = next;
    }
  }
}

function exists(): WriteFailureBody {
  return {
    code: 'WRITE-001',
    message: branchAlreadyExists,
    fields: [{ field: 'code', message: branchAlreadyExists }],
  };
}

function invalid(issues: readonly { path: PropertyKey[]; message: string }[]): WriteFailureBody {
  const fields = issues.flatMap((issue) => {
    const field = issue.path[0];
    return typeof field === 'string' ? [{ field, message: issue.message }] : [];
  });
  return { code: 'WRITE-001', message: 'The request is not valid.', fields };
}

function conflict(current: BranchData): WriteFailureBody {
  return {
    code: 'WRITE-003',
    message: 'Your save was not applied.',
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedBy },
      changedAt: current.updatedAt,
      server: { ...current },
    },
  };
}

function compare(left: BranchData, right: BranchData, query: BranchListRequest): number {
  const direction = query.sortDirection === 'desc' ? -1 : 1;
  const field = query.sortField;
  const a =
    field === 'company'
      ? left.companyName
      : field === 'registeredName'
        ? left.registeredName
        : textOf(left, field);
  const b =
    field === 'company'
      ? right.companyName
      : field === 'registeredName'
        ? right.registeredName
        : textOf(right, field);
  return a.localeCompare(b) * direction;
}

function textOf(row: BranchData, field: 'code' | 'name' | 'timeZone'): string {
  if (field === 'name') {
    return row.name;
  }
  if (field === 'timeZone') {
    return row.timeZone ?? '';
  }
  return row.code;
}
