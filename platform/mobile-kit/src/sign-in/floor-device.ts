import { z } from 'zod';
import { READ_TIMEOUT_MS } from '../api/field-api';
import { withTimeLimit } from '../time-limit';
import { errorCodeOf } from './floor-sign-in';
import { issuerUrl } from './issuer-url';
import { SignInError, SignInErrorCode } from './sign-in-error';

const STATUS_UNAUTHORIZED = 401;
const STATUS_TOO_MANY_REQUESTS = 429;
/** The policy's own default, for where no policy is known; an identity provider from before #651 does not send the warning time. */
export const DEFAULT_WARN_SECONDS = 60;
/** The code IAM puts in the 401 for a device that is unknown or revoked. */
const INVALID_DEVICE_CODE = 'INVALID_DEVICE';

const floorDeviceSchema = z.object({
  locationLabel: z.string().nullable(),
  branchId: z.string().min(1),
  pinLength: z.number().int().positive(),
  codePinAllowed: z.boolean(),
  idleMinutes: z.number().int().positive(),
  absoluteHours: z.number().int().positive(),
  warnSeconds: z.number().int().positive().default(DEFAULT_WARN_SECONDS),
  recent: z.array(
    z.object({ userId: z.string().min(1), displayName: z.string(), initials: z.string() }),
  ),
});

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
 * the device must be enrolled again, `throttled` after too many reads, `unreachable` with no network
 * or no answer in time, `invalid-settings` for an issuer that is not allowed, and `provider-failed`
 * for any other answer. No error carries the credential.
 */
export async function readFloorDevice(input: ReadFloorDeviceInput): Promise<FloorDevice> {
  if (!issuerUrl.safeParse(input.issuer).success) {
    throw new SignInError(
      SignInErrorCode.invalidSettings,
      'Sign-in settings field issuer is invalid.',
    );
  }
  // The limit covers reading the body too: a server can answer the headers and then stall.
  const response = await withTimeLimit(
    READ_TIMEOUT_MS,
    (signal) => postDeviceRead(input, signal),
    unreachable,
  );
  // Only IAM's own refusal: a 401 from a proxy on the way must not make the app ask to enrol again.
  if (
    response.status === STATUS_UNAUTHORIZED &&
    errorCodeOf(response.json) === INVALID_DEVICE_CODE
  ) {
    throw new SignInError(SignInErrorCode.deviceRefused, 'This device is not enrolled.');
  }
  if (response.status === STATUS_TOO_MANY_REQUESTS) {
    throw new SignInError(SignInErrorCode.throttled, 'Too many device reads. Try again later.');
  }
  if (!response.ok) {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      `The device read was answered with status ${response.status}.`,
    );
  }
  const device = floorDeviceSchema.safeParse(response.json);
  if (!device.success) {
    const field = device.error.issues[0]?.path.join('.') || 'the top level';
    throw new SignInError(
      SignInErrorCode.providerFailed,
      `The device read answer is not valid at ${field}.`,
    );
  }
  return device.data;
}

async function postDeviceRead(
  input: ReadFloorDeviceInput,
  signal: AbortSignal,
): Promise<{ status: number; ok: boolean; json: unknown }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${input.issuer.replace(/\/+$/, '')}/floor/device`, {
      method: 'POST',
      // Never followed: a redirect would send the credential on to another address.
      redirect: 'manual',
      // A session cookie from an earlier sign-in would trip the identity provider's origin check.
      credentials: 'omit',
      signal,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ deviceCredential: input.deviceCredential }),
    });
    return { status: response.status, ok: response.ok, json: parsedJson(await response.text()) };
  } catch {
    throw unreachable();
  }
}

/** An answer that is not JSON, such as a proxy's error page, has no body this app can read. */
function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Not `providerUnreachable()`: the launcher tells "no network" apart from a server fault. */
function unreachable(): SignInError {
  return new SignInError(
    SignInErrorCode.unreachable,
    'The identity provider could not be reached for the device read.',
  );
}
