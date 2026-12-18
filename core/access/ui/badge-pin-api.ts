import { z } from 'zod';
import {
  badgeDataSchema,
  issuedPinSchema,
  personFloorStateSchema,
  type IssueBadgeInput,
  type IssuePinInput,
  type PersonFloorState,
  type RevokeBadgeInput,
} from '@loomtiq/contracts';
import type { AdminResult } from './admin-api';
import { readResult } from './http-admin-api';

/** A repeat of the same command answers with the badge and no QR text: it is shown once only. */
const issuedBadgeAnswerSchema = badgeDataSchema.extend({ qrPayload: z.string().min(1).nullable() });

/** A repeat of the same command answers with the record and no PIN: it is shown once only. */
const issuedPinAnswerSchema = issuedPinSchema.extend({
  temporaryPin: issuedPinSchema.shape.temporaryPin.nullable(),
});

const revokedBadgeAnswerSchema = z.object({ userId: z.uuid() });

export type IssuedBadgeAnswer = z.infer<typeof issuedBadgeAnswerSchema>;
export type IssuedPinAnswer = z.infer<typeof issuedPinAnswerSchema>;

export interface BadgePinApi {
  /** The person's live badge and PIN state. It never holds a credential. */
  readFloorState(userId: string): Promise<AdminResult<PersonFloorState>>;
  issueBadge(body: IssueBadgeInput): Promise<AdminResult<IssuedBadgeAnswer>>;
  revokeBadge(body: RevokeBadgeInput): Promise<AdminResult<{ userId: string }>>;
  issuePin(body: IssuePinInput): Promise<AdminResult<IssuedPinAnswer>>;
}

const NOT_VALID = { code: 'WRITE-001', message: 'The request is not valid.' };

/** The answer's `data`, checked against its schema, or the write failure envelope. */
async function readChecked<T>(response: Response, schema: z.ZodType<T>): Promise<AdminResult<T>> {
  const result = await readResult<unknown>(response);
  if (!result.ok) {
    return result;
  }
  const checked = schema.safeParse(result.data);
  return checked.success ? { ok: true, ['data']: checked.data } : { ok: false, failure: NOT_VALID };
}

function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Browser client for the floor badge and PIN routes. Screens talk to the port, not to fetch. */
export function createHttpBadgePinApi(): BadgePinApi {
  return {
    async readFloorState(userId) {
      const response = await fetch(`/access/people/${encodeURIComponent(userId)}/floor`, {
        credentials: 'same-origin',
      });
      return readChecked(response, personFloorStateSchema);
    },
    async issueBadge(body) {
      return readChecked(await post('/access/badges', body), issuedBadgeAnswerSchema);
    },
    async revokeBadge(body) {
      return readChecked(await post('/access/badges/revoke', body), revokedBadgeAnswerSchema);
    },
    async issuePin(body) {
      return readChecked(await post('/access/pins/issue', body), issuedPinAnswerSchema);
    },
  };
}
