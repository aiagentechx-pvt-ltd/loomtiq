import { z } from 'zod';
import {
  accessRequestSchema,
  fulfilAccessRequestResultSchema,
  type AccessRequestItem,
  type FulfilAccessRequestInput,
  type FulfilAccessRequestResult,
} from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { AdminFailure } from './admin-api';

/** A refused plan reservation (`ENT-001`, `ENT-002`) carries what the plan allows. */
export interface AccessRequestFailure extends AdminFailure {
  kind?: string;
  limit?: number;
  inUse?: number;
}

export type AccessRequestResult<T> =
  { ok: true; data: T } | { ok: false; failure: AccessRequestFailure };

export interface AccessRequestApi {
  listOpen(): Promise<AccessRequestResult<AccessRequestItem[]>>;
  fulfil(
    id: string,
    body: FulfilAccessRequestInput,
  ): Promise<AccessRequestResult<FulfilAccessRequestResult>>;
}

const NOT_VALID: AccessRequestFailure = {
  code: 'WRITE-001',
  message: 'The request is not valid.',
};

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function failureOf(body: unknown): { ok: false; failure: AccessRequestFailure } {
  const parsed = writeFailureSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, failure: NOT_VALID };
  }
  const extra = body as { kind?: unknown; limit?: unknown; inUse?: unknown };
  return {
    ok: false,
    failure: {
      code: parsed.data.code,
      message: parsed.data.message,
      fields: parsed.data.fields,
      ...(typeof extra.kind === 'string' ? { kind: extra.kind } : {}),
      ...(typeof extra.limit === 'number' ? { limit: extra.limit } : {}),
      ...(typeof extra.inUse === 'number' ? { inUse: extra.inUse } : {}),
    },
  };
}

/** Browser client for the access-request endpoints. */
export function createHttpAccessRequestApi(): AccessRequestApi {
  return {
    async listOpen() {
      const response = await fetch('/access/access-requests?status=open', {
        credentials: 'same-origin',
      });
      const body = await readJson(response);
      if (!response.ok) {
        return failureOf(body);
      }
      const parsed = z.object({ data: z.array(accessRequestSchema) }).safeParse(body);
      return parsed.success ? { ok: true, data: parsed.data.data } : failureOf(null);
    },
    async fulfil(id, request) {
      const response = await fetch(`/access/access-requests/${encodeURIComponent(id)}/fulfil`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      });
      const body = await readJson(response);
      if (!response.ok) {
        return failureOf(body);
      }
      const parsed = fulfilAccessRequestResultSchema.safeParse(body);
      return parsed.success ? { ok: true, data: parsed.data } : failureOf(null);
    },
  };
}
