import {
  createOrganisationSchema,
  organisationAlreadyExists,
  updateOrganisationSchema,
  type OrganisationData,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type {
  OrganisationApi,
  OrganisationHistoryRow,
  OrganisationWriteResult,
} from './organisation-api';

function invalid(message: string, fields?: { field: string; message: string }[]): WriteFailureBody {
  return { code: 'WRITE-001', message, fields };
}

function issues(error: {
  issues: readonly { path: PropertyKey[]; message: string }[];
}): WriteFailureBody {
  return invalid(
    'The request is not valid.',
    error.issues.map((issue) => ({
      field: String(issue.path[0] ?? 'root'),
      message: issue.message,
    })),
  );
}

/**
 * One in-memory organisation for the screen tests and Storybook.
 * `touch` is the other writer used by the conflict case.
 */
export class MemoryOrganisationApi implements OrganisationApi {
  private record: OrganisationData | null;
  private readonly historyRows: OrganisationHistoryRow[] = [];

  constructor(
    record: OrganisationData | null = null,
    private readonly now: () => Date = () => new Date('2026-10-26T03:44:00.000Z'),
  ) {
    this.record = record;
  }

  load() {
    return { ok: true as const, data: this.record };
  }

  create(body: unknown): OrganisationWriteResult {
    const parsed = createOrganisationSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, failure: issues(parsed.error) };
    }
    if (this.record) {
      if (this.record.code.toLowerCase() === parsed.data.code.toLowerCase()) {
        return {
          ok: false,
          failure: invalid(organisationAlreadyExists, [
            { field: 'code', message: organisationAlreadyExists },
          ]),
        };
      }
      if (this.record.name.toLowerCase() === parsed.data.name.toLowerCase()) {
        return {
          ok: false,
          failure: invalid(organisationAlreadyExists, [
            { field: 'name', message: organisationAlreadyExists },
          ]),
        };
      }
      return { ok: false, failure: invalid(organisationAlreadyExists) };
    }
    const at = this.now().toISOString();
    this.record = {
      id: '0199b2a0-7c31-7abc-8def-000000000001',
      code: parsed.data.code,
      name: parsed.data.name,
      version: 1,
      createdAt: at,
      createdBy: 'dev@example.com',
      updatedAt: at,
      updatedBy: 'dev@example.com',
    };
    this.remember('name', '', parsed.data.name, 'dev@example.com');
    return { ok: true, data: this.record };
  }

  update(body: unknown): OrganisationWriteResult {
    const parsed = updateOrganisationSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, failure: issues(parsed.error) };
    }
    if (!this.record) {
      return { ok: false, failure: { code: 'WRITE-002', message: 'The record was not found.' } };
    }
    if (parsed.data.version !== this.record.version) {
      return {
        ok: false,
        failure: {
          code: 'WRITE-003',
          message: 'Your save was not applied.',
          conflict: {
            version: this.record.version,
            changedBy: { type: 'user', displayName: this.record.updatedBy },
            changedAt: this.record.updatedAt,
            server: this.record,
          },
        },
      };
    }
    const before = this.record.name;
    this.record = {
      ...this.record,
      name: parsed.data.name,
      version: this.record.version + 1,
      updatedAt: this.now().toISOString(),
      updatedBy: 'dev@example.com',
    };
    this.remember('name', before, parsed.data.name, 'dev@example.com');
    return { ok: true, data: this.record };
  }

  history(): readonly OrganisationHistoryRow[] {
    return this.historyRows;
  }

  /** Another writer. The next save with the old version is a conflict. */
  touch(name: string, changedBy = 'Demo Clerk'): void {
    if (!this.record) {
      return;
    }
    const before = this.record.name;
    this.record = {
      ...this.record,
      name,
      version: this.record.version + 1,
      updatedAt: this.now().toISOString(),
      updatedBy: changedBy,
    };
    this.remember('name', before, name, changedBy);
  }

  private remember(field: string, before: string, after: string, actorLabel: string): void {
    this.historyRows.unshift({
      occurredAt: this.now().toISOString(),
      actorLabel,
      field,
      before,
      after,
    });
  }
}
