import { z } from 'zod';
import { READ_TIMEOUT_MS } from '../api/field-api';
import { withTimeLimit } from '../time-limit';
import { SignInError, SignInErrorCode } from './sign-in-error';

const STATUS_UNAUTHORIZED = 401;
/** The code IAM puts in the 401 for a device that is unknown or revoked. */
const INVALID_DEVICE_CODE = 'INVALID_DEVICE';

const floorDeviceSchema = z.object({
  locationLabel: z.string().nullable(),
  branchId: z.string().min(1),
  pinLength: z.number().int().positive(),
  codePinAllowed: z.boolean(),
  idleMinutes: z.number().int().positive(),
  absoluteHours: z.number().int().positive(),
  recent: z.array(
    z.object({ userId: z.string().min(1), displayName: z.string(), initials: z.string() }),
  ),
});
const refusalSchema = z.object({ code: z.string() });

/** What an enrolled device reads before anyone signs in: its place, its policy and its recent people. */
export type FloorDevice = z.infer<typeof floorDeviceSchema>;

export interface ReadFloorDeviceInput {
  issuer: string;
  /** The secret of the enrolled device (ADR-0023 A1.3). */
  deviceCredential: string;
  fetchImpl?: typeof fetch;
}

/**
 * Asks IAM what this enrolled device may offer. Fails with a `SignInError`: `device-refused` when
 * the device must be enrolled again, `unreachable` with no network or no answer in time, and
 * `provider-failed` for anything else. No error carries the credential.
 */
export async function readFloorDevice(input: ReadFloorDeviceInput): Promise<FloorDevice> {
  const response = await withTimeLimit(
    READ_TIMEOUT_MS,
    (signal) => postDeviceRead(input, signal),
    unreachable,
  );
  if (response.status === STATUS_UNAUTHORIZED && isDeviceRefusal(response.json)) {
    throw new SignInError(SignInErrorCode.deviceRefused, 'This device is not enrolled.');
  }
  if (!response.ok) {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      `The device read was answered with status ${response.status}.`,
    );
  }
  const device = floorDeviceSchema.safeParse(response.json);
  if (!device.success) {
    const field = device.error.issues[0]?.path.join('.') || 'the answer';
    throw new SignInError(
      SignInErrorCode.providerFailed,
      `The device read does not match at ${field}.`,
    );
  }
  return device.data;
}

async function postDeviceRead(
  input: ReadFloorDeviceInput,
  signal: AbortSignal,
): Promise<{ status: number; ok: boolean; json: unknown }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${input.issuer.replace(/\/+$/, '')}/floor/device`, {
      method: 'POST',
      // A session cookie from an earlier sign-in would trip the identity provider's origin check.
      credentials: 'omit',
      signal,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ deviceCredential: input.deviceCredential }),
    });
  } catch {
    throw unreachable();
  }
  const json: unknown = await response.json().catch(() => null);
  return { status: response.status, ok: response.ok, json };
}

/** Only IAM's own refusal: a 401 from a proxy on the way must not make the app ask to enrol again. */
function isDeviceRefusal(json: unknown): boolean {
  const refusal = refusalSchema.safeParse(json);
  return refusal.success && refusal.data.code === INVALID_DEVICE_CODE;
}

function unreachable(): SignInError {
  return new SignInError(
    SignInErrorCode.unreachable,
    'The identity provider could not be reached for the device read.',
  );
}
