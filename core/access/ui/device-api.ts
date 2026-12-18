import { z } from 'zod';
import {
  deviceDataSchema,
  deviceListSchema,
  type DeviceData,
  type EnrolDeviceInput,
  type RevokeDeviceInput,
} from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { AdminFailure, AdminResult, AssignmentPlace } from './admin-api';

/** A branch as the device screen sees it. An inactive one is named in the list but not offered for a new device. */
export type DevicePlace = AssignmentPlace & { active?: boolean };

/** A repeat of an enrolment answers with the device and no credential: it is shown once only. */
const enrolledDeviceAnswerSchema = deviceDataSchema.extend({
  deviceCredential: z.string().min(1).nullable(),
});

export type EnrolledDeviceAnswer = z.infer<typeof enrolledDeviceAnswerSchema>;

export interface DeviceApi {
  /** Every device of the customer, revoked ones included. */
  listDevices(): Promise<AdminResult<DeviceData[]>>;
  /** The branches in the administrator's scope, inactive ones included. */
  listPlaces(): Promise<AdminResult<DevicePlace[]>>;
  enrolDevice(body: EnrolDeviceInput): Promise<AdminResult<EnrolledDeviceAnswer>>;
  revokeDevice(id: string, body: RevokeDeviceInput): Promise<AdminResult<DeviceData>>;
}

const NOT_VALID: AdminFailure = { code: 'WRITE-001', message: 'The request is not valid.' };

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** The answer's `data`, checked against its schema, or the write failure envelope. */
async function readChecked<T>(response: Response, schema: z.ZodType<T>): Promise<AdminResult<T>> {
  const body = await readBody(response);
  if (response.ok) {
    const answer = z.object({ ['data']: schema }).safeParse(body);
    return answer.success
      ? { ok: true, ['data']: answer.data['data'] }
      : { ok: false, failure: NOT_VALID };
  }
  const failure = writeFailureSchema.safeParse(body);
  if (!failure.success) {
    return { ok: false, failure: NOT_VALID };
  }
  const { code, message, fields, conflict } = failure.data;
  return { ok: false, failure: { code, message, fields, conflict } };
}

const placesAnswerSchema = z.array(
  z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    companyId: z.string(),
    companyName: z.string(),
    active: z.boolean().optional(),
  }),
);

function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Browser client for the floor device routes. Screens talk to the port, not to fetch. */
export function createHttpDeviceApi(): DeviceApi {
  return {
    async listDevices() {
      const response = await fetch('/access/devices?state=all', { credentials: 'same-origin' });
      return readChecked(response, deviceListSchema);
    },
    async listPlaces() {
      const response = await fetch('/master-data/organisation/branch-labels', {
        credentials: 'same-origin',
      });
      const result = await readChecked(response, z.object({ branches: placesAnswerSchema }));
      return result.ok ? { ok: true, ['data']: result.data.branches } : result;
    },
    async enrolDevice(body) {
      return readChecked(await post('/access/devices', body), enrolledDeviceAnswerSchema);
    },
    async revokeDevice(id, body) {
      return readChecked(
        await post(`/access/devices/${encodeURIComponent(id)}/revoke`, body),
        deviceDataSchema,
      );
    },
  };
}
