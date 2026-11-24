import {
  ownEmploymentSource,
  type EmployeeData,
  type EmployeeOptions,
  type ExitPolicy,
  type SeparationData,
} from '@loomtiq/contracts';
import type {
  EmployeeApi,
  EmployeeListRequest,
  EmployeeLoadResult,
  EmployeeWriteResult,
} from './employee-api';

const STAMP = '2026-11-01T04:00:00.000Z';

function failure(code: string, message: string, field?: string): EmployeeWriteResult {
  return {
    ok: false,
    failure: { code, message, ...(field ? { fields: [{ field, message }] } : {}) },
  };
}

function fieldOf(body: unknown, name: string): string {
  const value = (body as Record<string, unknown> | null)?.[name];
  return typeof value === 'string' ? value : '';
}

/** In-memory store for stories and screen tests. It keeps the screen's states honest, not the server's rules. */
export class MemoryEmployeeApi implements EmployeeApi {
  private rows: EmployeeData[];
  private nextId = 1;
  readonly calls: string[] = [];

  constructor(
    rows: readonly EmployeeData[] = [],
    private readonly optionsData: EmployeeOptions = { companies: [], branches: [] },
    private exitPolicy: ExitPolicy = 'manual',
  ) {
    this.rows = rows.map((row) => ({ ...row }));
  }

  list(query: EmployeeListRequest) {
    this.calls.push(`list:${query.status}:${query.search}`);
    const search = query.search.trim().toLowerCase();
    const shared = this.rows.filter(
      (row) =>
        (search.length === 0 ||
          row.code.toLowerCase().includes(search) ||
          row.fullName.toLowerCase().includes(search) ||
          row.designation.toLowerCase().includes(search)) &&
        (!query.fnfStatus || row.separation?.fnfStatus === query.fnfStatus) &&
        (query.accessRequested === undefined ||
          (row.accessRequest?.state === 'open') === query.accessRequested) &&
        (!query.companyId || row.companyId === query.companyId) &&
        (!query.homeBranchId || row.homeBranchId === query.homeBranchId),
    );
    const key = query.sortField;
    const sorted = shared
      .filter((row) => row.status === query.status)
      .sort(
        (left, right) =>
          left[key].localeCompare(right[key]) * (query.sortDirection === 'desc' ? -1 : 1),
      );
    const from = (query.page - 1) * query.pageSize;
    return {
      rows: sorted.slice(from, from + query.pageSize),
      total: sorted.length,
      activeCount: shared.filter((row) => row.status === 'active').length,
      inactiveCount: shared.filter((row) => row.status === 'inactive').length,
    };
  }

  options() {
    return this.optionsData;
  }

  get(code: string): EmployeeLoadResult {
    const row = this.rows.find((item) => item.code.toLowerCase() === code.toLowerCase());
    return { ok: true, data: row ? { ...row } : null };
  }

  create(body: unknown): EmployeeWriteResult {
    this.calls.push('create');
    const code = fieldOf(body, 'code');
    if (this.rows.some((row) => row.code.toLowerCase() === code.toLowerCase())) {
      return failure('WRITE-001', 'The request is not valid.', 'code');
    }
    const row: EmployeeData = {
      id: `00000000-0000-7000-8000-${String(this.nextId++).padStart(12, '0')}`,
      code,
      fullName: fieldOf(body, 'fullName'),
      designation: fieldOf(body, 'designation'),
      dateOfJoining: fieldOf(body, 'dateOfJoining'),
      workEmail: fieldOf(body, 'workEmail') || null,
      mobile: fieldOf(body, 'mobile') || null,
      companyId: fieldOf(body, 'companyId'),
      homeBranchId: fieldOf(body, 'homeBranchId'),
      status: 'active',
      statusReason: null,
      statusEffectiveOn: null,
      source: ownEmploymentSource,
      externalRef: null,
      separation: null,
      accessRequest: null,
      exitPolicy: this.exitPolicy,
      version: 1,
      createdAt: STAMP,
      createdBy: 'Memory',
      updatedAt: STAMP,
      updatedBy: 'Memory',
    };
    this.rows.push(row);
    return { ok: true, data: { ...row } };
  }

  private change(
    code: string,
    version: unknown,
    apply: (row: EmployeeData) => EmployeeData | EmployeeWriteResult,
    versioned: 'employee' | 'separation' | 'access' | 'none' = 'employee',
  ): EmployeeWriteResult {
    const index = this.rows.findIndex((item) => item.code.toLowerCase() === code.toLowerCase());
    const row = this.rows[index];
    if (!row) {
      return failure('WRITE-002', 'The record was not found.');
    }
    const current =
      versioned === 'employee'
        ? row.version
        : versioned === 'separation'
          ? row.separation?.version
          : versioned === 'access'
            ? row.accessRequest?.version
            : undefined;
    if (versioned !== 'none' && current !== version) {
      return failure('WRITE-003', 'Your save was not applied.');
    }
    const next = apply({ ...row });
    if ('ok' in next) {
      return next;
    }
    this.rows[index] = next;
    return { ok: true, data: { ...next } };
  }

  update(code: string, body: unknown): EmployeeWriteResult {
    this.calls.push('update');
    return this.change(code, (body as { version?: unknown }).version, (row) => ({
      ...row,
      fullName: fieldOf(body, 'fullName'),
      designation: fieldOf(body, 'designation'),
      dateOfJoining: fieldOf(body, 'dateOfJoining'),
      workEmail: fieldOf(body, 'workEmail') || null,
      mobile: fieldOf(body, 'mobile') || null,
      companyId: fieldOf(body, 'companyId'),
      homeBranchId: fieldOf(body, 'homeBranchId'),
      version: row.version + 1,
    }));
  }

  setStatus(code: string, body: unknown): EmployeeWriteResult {
    this.calls.push('setStatus');
    const status = fieldOf(body, 'status') === 'inactive' ? 'inactive' : 'active';
    return this.change(code, (body as { version?: unknown }).version, (row) => {
      if (row.status === status) {
        return failure('WRITE-001', 'The request is not valid.', 'status');
      }
      return {
        ...row,
        status,
        statusReason: fieldOf(body, 'reason'),
        statusEffectiveOn: fieldOf(body, 'effectiveOn'),
        version: row.version + 1,
      };
    });
  }

  recordSeparation(code: string, body: unknown): EmployeeWriteResult {
    this.calls.push('recordSeparation');
    return this.change(
      code,
      undefined,
      (row) => ({ ...row, separation: separationFrom(body, 1, 'draft') }),
      'none',
    );
  }

  updateSeparation(code: string, body: unknown): EmployeeWriteResult {
    this.calls.push('updateSeparation');
    return this.change(
      code,
      (body as { version?: unknown }).version,
      (row) => ({
        ...row,
        separation: separationFrom(body, (row.separation?.version ?? 0) + 1, 'draft'),
      }),
      'separation',
    );
  }

  approveSeparation(code: string, body: unknown): EmployeeWriteResult {
    this.calls.push('approveSeparation');
    return this.change(
      code,
      (body as { version?: unknown }).version,
      (row) => {
        if (!row.separation) {
          return row;
        }
        const inactive = this.exitPolicy === 'on_separation_approved';
        return {
          ...row,
          status: inactive ? 'inactive' : row.status,
          statusReason: inactive ? 'Separation approved.' : row.statusReason,
          statusEffectiveOn: inactive ? row.separation.lastWorkingDay : row.statusEffectiveOn,
          separation: {
            ...row.separation,
            state: 'approved',
            approvedBy: 'Memory',
            approvedAt: STAMP,
            version: row.separation.version + 1,
          },
        };
      },
      'separation',
    );
  }

  settleFnf(code: string, body: unknown): EmployeeWriteResult {
    this.calls.push('settleFnf');
    return this.change(
      code,
      (body as { version?: unknown }).version,
      (row) => {
        if (!row.separation) {
          return row;
        }
        return {
          ...row,
          separation: {
            ...row.separation,
            fnfStatus: 'settled',
            fnfSettledOn: fieldOf(body, 'settledOn'),
            fnfReference: fieldOf(body, 'reference'),
            version: row.separation.version + 1,
          },
        };
      },
      'separation',
    );
  }

  requestAccess(code: string, body: unknown): EmployeeWriteResult {
    this.calls.push('requestAccess');
    return this.change(
      code,
      undefined,
      (row) => ({
        ...row,
        accessRequest: {
          id: `00000000-0000-7000-9000-${String(this.nextId++).padStart(12, '0')}`,
          state: 'open',
          requestedBy: 'Memory',
          requestedAt: STAMP,
          note: fieldOf(body, 'note'),
          version: 1,
        },
      }),
      'none',
    );
  }

  cancelAccessRequest(code: string, body: unknown): EmployeeWriteResult {
    this.calls.push('cancelAccessRequest');
    return this.change(
      code,
      (body as { version?: unknown }).version,
      (row) =>
        row.accessRequest
          ? { ...row, accessRequest: { ...row.accessRequest, state: 'cancelled', version: 2 } }
          : row,
      'access',
    );
  }
}

function separationFrom(body: unknown, version: number, state: 'draft'): SeparationData {
  const applicable = (body as { fnfApplicable?: unknown }).fnfApplicable !== false;
  return {
    id: '00000000-0000-7000-a000-000000000001',
    lastWorkingDay: fieldOf(body, 'lastWorkingDay'),
    reason: fieldOf(body, 'reason') as SeparationData['reason'],
    remarks: fieldOf(body, 'remarks'),
    state,
    approvedBy: null,
    approvedAt: null,
    fnfStatus: applicable ? 'pending' : 'not_applicable',
    fnfSettledOn: null,
    fnfReference: null,
    version,
  };
}
