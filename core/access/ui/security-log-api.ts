import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { AdminResult } from './admin-api';

/**
 * The API's security log shapes, where `changes` replaces `before` and `after`.
 * Replace with `securityEventChangeSchema` and the row schema from `@loomtiq/contracts` when that
 * change is on `develop`.
 */
export const SECURITY_ACTIVITIES = [
  'login',
  'logout',
  'password-change',
  'branch-change',
  'year-change',
  'session-termination',
  'access-change',
  'exit-restriction',
  'activity',
  'failed-login',
] as const;

export type SecurityActivity = (typeof SECURITY_ACTIVITIES)[number];

export interface SecurityEvent {
  id: string;
  /** UTC instant. */
  at: string;
  /** Null for a failed sign-in with an unknown code, and for events not about one employee. */
  employeeCode: string | null;
  employeeName: string | null;
  activity: string;
  /** A short factual line, already in the user's language. */
  detail: string;
  /** One entry per value that changed, already translated. Null means there was no value. */
  changes: { label: string; before: string | null; after: string | null }[];
  client: { ip: string | null; userAgent: string | null } | null;
}

export interface SecurityEventQuery {
  /** UTC instants. The range may be at most 92 days. */
  from: string;
  to: string;
  employeeCode?: string;
  activity?: SecurityActivity;
  page: number;
  pageSize: 25 | 50 | 100;
}

export interface SecurityEventPage {
  rows: SecurityEvent[];
  total: number;
}

export interface SecurityLogApi {
  listEvents(query: SecurityEventQuery): Promise<AdminResult<SecurityEventPage>>;
}

/** Browser client for `GET /audit/security-events`. Read-only: no route changes an entry. */
export function createHttpSecurityLogApi(): SecurityLogApi {
  return {
    async listEvents(query) {
      const params = new URLSearchParams({
        from: query.from,
        to: query.to,
        page: String(query.page),
        pageSize: String(query.pageSize),
      });
      if (query.employeeCode) {
        params.set('employeeCode', query.employeeCode);
      }
      if (query.activity) {
        params.set('activity', query.activity);
      }
      const response = await fetch(`/audit/security-events?${params.toString()}`, {
        credentials: 'same-origin',
      });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (response.ok && typeof body === 'object' && body !== null && 'data' in body) {
        return { ok: true, data: (body as { data: SecurityEventPage }).data };
      }
      const parsed = writeFailureSchema.safeParse(body);
      return {
        ok: false,
        failure: parsed.success
          ? { code: parsed.data.code, message: parsed.data.message, fields: parsed.data.fields }
          : { code: 'WRITE-001', message: 'The request is not valid.' },
      };
    },
  };
}
