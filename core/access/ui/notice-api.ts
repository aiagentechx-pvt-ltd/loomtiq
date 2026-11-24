import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { AdminResult } from './admin-api';

/**
 * The API's notice shapes, copied exactly. Replace with the schemas from
 * `@loomtiq/contracts` when they land there.
 */
export interface Notice {
  id: string;
  text: string;
  /** UTC instant. */
  validFrom: string;
  /** UTC instant. Null means no end. */
  validTo: string | null;
  /** An application id. Null means every application. */
  application: string | null;
  version: number;
}

export type NoticeState = 'current' | 'scheduled' | 'past' | 'all';

export interface NoticeInput {
  text: string;
  validFrom: string;
  validTo: string | null;
  application: string | null;
}

export interface NoticeApplication {
  id: 'web' | 'mobile';
  name: string;
}

export interface NoticeApi {
  listNotices(state: NoticeState): Promise<AdminResult<Notice[]>>;
  createNotice(body: NoticeInput): Promise<AdminResult<Notice>>;
  updateNotice(id: string, body: NoticeInput & { version: number }): Promise<AdminResult<Notice>>;
  listApplications(): Promise<AdminResult<NoticeApplication[]>>;
}

async function readResult<T>(response: Response): Promise<AdminResult<T>> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (response.ok && typeof body === 'object' && body !== null && 'data' in body) {
    return { ok: true, data: (body as { data: T }).data };
  }
  const parsed = writeFailureSchema.safeParse(body);
  if (parsed.success) {
    return {
      ok: false,
      failure: {
        code: parsed.data.code,
        message: parsed.data.message,
        fields: parsed.data.fields,
        conflict: parsed.data.conflict,
      },
    };
  }
  return { ok: false, failure: { code: 'WRITE-001', message: 'The request is not valid.' } };
}

function send(path: string, init?: RequestInit): Promise<Response> {
  return fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
  });
}

/** Browser client for the sign-in notice routes. Screens talk to the port, not to fetch. */
export function createHttpNoticeApi(): NoticeApi {
  return {
    async listNotices(state) {
      return readResult(await send(`/access/notices?state=${state}`));
    },
    async createNotice(body) {
      return readResult(
        await send('/access/notices', { method: 'POST', body: JSON.stringify(body) }),
      );
    },
    async updateNotice(id, body) {
      return readResult(
        await send(`/access/notices/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        }),
      );
    },
    async listApplications() {
      return readResult(await send('/access/applications'));
    },
  };
}
