import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The known device: a browser where this account's owner has already signed in with a right
 * password. Wrong guesses made elsewhere do not delay it (the per-account counter is skipped), but
 * its attempts still count per client address and per customer.
 *
 * The cookie is `HttpOnly` and holds at most `MAX_ENTRIES` entries of 20 bytes, base64url. An entry
 * is the expiry (seconds since 1970, 4 bytes) and the first 16 bytes of an HMAC over the account's
 * keyed digest (`attemptKey`) and that expiry. The digest is the same for a code that exists and
 * one that does not, so the check does the same HMAC work for both.
 */
export const KNOWN_DEVICE_COOKIE = 'lq_known_device';

/** Where the cookie is sent: the sign-in route that reads it, and nothing else. */
const KNOWN_DEVICE_PATH = '/api/auth/sign-in/employee-code';

/** Ninety days. */
export const KNOWN_DEVICE_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

const MAX_ENTRIES = 10;
const EXPIRY_BYTES = 4;
const MAC_BYTES = 16;
const ENTRY_BYTES = EXPIRY_BYTES + MAC_BYTES;
/** A longer value is not one this code wrote. Ten entries are 267 characters, so it never cuts a real cookie. */
const VALUE_LIMIT = 1024;

/** What a check needs: IAM's secret, the cookie as received, the account's keyed digest and the time. */
interface DeviceInput {
  secret: string;
  cookieValue: string | null | undefined;
  accountKey: string;
  now?: Date;
}

/** The MAC of one entry, keyed from IAM's secret for this cookie only. */
function macOf(secret: string, accountKey: string, expirySeconds: number): Buffer {
  const key = createHmac('sha256', secret).update('lq-known-device').digest();
  return createHmac('sha256', key)
    .update(`${accountKey}\n${expirySeconds}`)
    .digest()
    .subarray(0, MAC_BYTES);
}

/** The entries of a cookie value, or none when it is not one this code wrote. */
function entriesOf(value: string | null | undefined): Buffer[] {
  if (typeof value !== 'string' || value.length === 0 || value.length > VALUE_LIMIT) {
    return [];
  }
  const bytes = Buffer.from(value, 'base64url');
  if (
    bytes.length === 0 ||
    bytes.length % ENTRY_BYTES !== 0 ||
    bytes.length > MAX_ENTRIES * ENTRY_BYTES
  ) {
    return [];
  }
  const entries: Buffer[] = [];
  for (let start = 0; start < bytes.length; start += ENTRY_BYTES) {
    entries.push(bytes.subarray(start, start + ENTRY_BYTES));
  }
  return entries;
}

function entryIsFor(device: DeviceInput, entry: Buffer, nowSeconds: number): boolean {
  const expiry = entry.readUInt32BE(0);
  const expected = macOf(device.secret, device.accountKey, expiry);
  const matches = timingSafeEqual(entry.subarray(EXPIRY_BYTES), expected);
  return matches && expiry > nowSeconds;
}

/** Whether the cookie holds a live entry for this account. Every entry is checked, so the work does not depend on the account. */
export function isKnownDevice(device: DeviceInput): boolean {
  const nowSeconds = Math.floor((device.now ?? new Date()).getTime() / 1000);
  let known = false;
  for (const entry of entriesOf(device.cookieValue)) {
    known = entryIsFor(device, entry, nowSeconds) || known;
  }
  return known;
}

/** The cookie value after a right password: this account's entry is new, expired ones go, and the oldest go past ten. */
export function withKnownDevice(device: DeviceInput): string {
  const nowSeconds = Math.floor((device.now ?? new Date()).getTime() / 1000);
  const expiry = nowSeconds + KNOWN_DEVICE_MAX_AGE_SECONDS;
  const kept = entriesOf(device.cookieValue).filter(
    (entry) => entry.readUInt32BE(0) > nowSeconds && !entryIsFor(device, entry, nowSeconds),
  );
  const fresh = Buffer.alloc(ENTRY_BYTES);
  fresh.writeUInt32BE(expiry, 0);
  macOf(device.secret, device.accountKey, expiry).copy(fresh, EXPIRY_BYTES);
  return Buffer.concat([...kept, fresh].slice(-MAX_ENTRIES)).toString('base64url');
}

/** The attributes of the cookie. `SameSite=Lax` and `secure` follow the remembered-employee cookie. */
export function knownDeviceCookieAttributes(secure: boolean): {
  httpOnly: true;
  sameSite: 'lax';
  path: string;
  secure: boolean;
  maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: KNOWN_DEVICE_PATH,
    secure,
    maxAge: KNOWN_DEVICE_MAX_AGE_SECONDS,
  };
}
