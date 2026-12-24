import { and, eq } from 'drizzle-orm';
import { hashBadgePayload, findBadgeUser } from './badge.js';
import { throttleAddress } from './client-address.js';
import {
  findDeviceByCredentialIncludingRevoked,
  hashFloorCredential,
  type FloorDevice,
} from './floor-device.js';
import { isRecentOnDevice } from './floor-recent.js';
import { findLoginUserId, loginKeyOf, type Iam } from './login.js';
import { HashPoolBusyError } from './password-hash.js';
import { verifyPinHash } from './pin.js';
import { resolvePolicy } from './policy.js';
import { login, pinCredential } from './schema.js';
import {
  attemptKey,
  beginAttempt,
  discardAttempt,
  finishAttempt,
  settleUnlock,
  type AttemptSource,
  type FailureCategory,
} from './sign-in-attempts.js';

/** A customer that does not exist: its policy is the defaults, so a failure with no customer is still throttled. */
export const NO_ORGANISATION = '00000000-0000-0000-0000-000000000000';
/** A person that does not exist, so an unknown person still costs the same read as a known one. */
const NO_PERSON = '00000000-0000-0000-0000-000000000000';

/** A tile may be a few places below what the device shows: a newer sign-in can push someone off it before they tap. */
const RECENT_WINDOW_FACTOR = 2;

/** One of the three ways the floor names a person. */
export type FloorPerson = { badgeToken: string } | { employeeCode: string } | { userId: string };

export interface FloorCheckInput {
  /** The credential the enrolled device holds. */
  deviceCredential: string;
  person: FloorPerson;
  pin: string;
  /** Where the request came from, for the throttle. */
  client: { ip: string; userAgent: string | null };
}

/** The `issued_at` and `expires_at` of the temporary PIN row a check verified. */
export interface VerifiedTemporaryPin {
  issuedAt: Date;
  expiresAt: Date | null;
}

/**
 * `ok`: the person is who the badge, code or tile says. `wrong`: not accepted, and the answer says
 * no more: an unknown device, badge, code or person, a wrong or expired PIN, a code that may not be
 * used with a PIN, and a throttled attempt all look the same. `access-not-active`: the PIN was
 * right but the login is disabled. `busy`: too many checks were running and nothing was checked.
 */
export type FloorCheckResult =
  | {
      status: 'ok';
      userId: string;
      mustChangePin: boolean;
      /** The temporary PIN row that was verified, so only that row is used up. Absent for a PIN the person chose. */
      temporaryPin?: VerifiedTemporaryPin;
    }
  | { status: 'wrong' }
  | { status: 'access-not-active' }
  | { status: 'busy' };

interface FloorPersonRow {
  userId: string;
  loginKey: string;
  disabledAt: Date | null;
  pinHash: string | null;
  pinMustChange: boolean | null;
  pinExpiresAt: Date | null;
  pinIssuedAt: Date | null;
}

type Throttle = Awaited<ReturnType<typeof resolvePolicy>>['values']['throttle'];
type FloorPolicy = Awaited<ReturnType<typeof resolvePolicy>>['values']['floor'];

/** The person's login and PIN in one organisation, or null. One read, whether or not the person exists. */
async function readFloorPerson(
  iam: Iam,
  organizationId: string,
  userId: string | null,
): Promise<FloorPersonRow | null> {
  const [row] = await iam.db
    .select({
      userId: login.userId,
      loginKey: login.loginKey,
      disabledAt: login.disabledAt,
      pinHash: pinCredential.hash,
      pinMustChange: pinCredential.mustChange,
      pinExpiresAt: pinCredential.expiresAt,
      pinIssuedAt: pinCredential.issuedAt,
    })
    .from(login)
    .leftJoin(
      pinCredential,
      and(
        eq(pinCredential.userId, login.userId),
        eq(pinCredential.organizationId, login.organizationId),
      ),
    )
    .where(and(eq(login.organizationId, organizationId), eq(login.userId, userId ?? NO_PERSON)));
  return row ?? null;
}

async function findPersonUserId(
  iam: Iam,
  organizationId: string,
  person: FloorPerson,
): Promise<string | null> {
  if ('badgeToken' in person) {
    const found = await findBadgeUser(iam.db, { organizationId, token: person.badgeToken });
    return found?.userId ?? null;
  }
  if ('employeeCode' in person) {
    return findLoginUserId(iam, { organizationId, loginId: person.employeeCode });
  }
  return person.userId;
}

/** What an unknown person is counted under: a known one is counted under their login key. */
function unknownPersonKey(person: FloorPerson): string {
  if ('badgeToken' in person) {
    return `badge:${hashBadgePayload(person.badgeToken)}`;
  }
  if ('employeeCode' in person) {
    return loginKeyOf(person.employeeCode);
  }
  return `user:${person.userId}`;
}

function unknownPersonCategory(person: FloorPerson): FailureCategory {
  return 'badgeToken' in person ? 'unknown-badge' : 'unknown-code';
}

/**
 * The refusal for a way in the customer has switched off, or null. `codePinAllowed` governs only the
 * code. A user id is a tile from the recent list, so it needs `recentShown`; that it is on the
 * device's own list is checked after, in `checkFloorCredential`.
 */
function wayInRefusal(person: FloorPerson, floor: FloorPolicy): FailureCategory | null {
  if ('employeeCode' in person && !floor.codePinAllowed) {
    return 'code-pin-not-allowed';
  }
  if ('userId' in person && !floor.recentShown) {
    return 'recent-not-allowed';
  }
  return null;
}

/**
 * Checks a typed PIN against the person's stored one: `accepted`, `wrong`, or `expired` for a right
 * temporary PIN that has run out. A throttled attempt is not hashed at all, and an expired PIN is
 * refused after the same hashing a right one costs.
 */
export async function pinIsAccepted(input: {
  stored: { hash: string | null; expiresAt: Date | null };
  typed: string;
  throttled: boolean;
  now?: Date;
}): Promise<'accepted' | 'wrong' | 'expired'> {
  const verified = await verifyPinHash({
    stored: input.stored.hash,
    pin: input.typed,
    skip: input.throttled,
  });
  if (!verified) {
    return 'wrong';
  }
  const expiresAt = input.stored.expiresAt;
  return expiresAt === null || expiresAt > (input.now ?? new Date()) ? 'accepted' : 'expired';
}

interface Refusal {
  source: AttemptSource;
  throttle: Throttle;
  category: FailureCategory;
}

/**
 * Records a refusal that needs no PIN check as a failure, or as throttled when the throttle says
 * wait, so it counts as any other guess does.
 */
export async function recordRefusal(iam: Iam, refusal: Refusal): Promise<FloorCheckResult> {
  const { source, throttle, category } = refusal;
  const attempt = await beginAttempt(iam.db, source, throttle);
  let settled = false;
  try {
    await finishAttempt(
      iam.db,
      attempt.id,
      source,
      attempt.throttled
        ? { outcome: 'throttled', category: 'throttled' }
        : { outcome: 'failure', category },
    );
    settled = true;
    return { status: 'wrong' };
  } finally {
    if (!settled) {
      await discardAttempt(iam.db, attempt.id).catch(() => undefined);
    }
  }
}

/**
 * The source of an attempt that is about the device and no person: counted under the device, or
 * under the customer-less hash of the credential when no device has it.
 */
export function deviceSourceOf(input: {
  secret: string;
  device: FloorDevice | null;
  deviceCredential: string;
  client: { ip: string; userAgent: string | null };
}): AttemptSource {
  const { secret, device, deviceCredential, client } = input;
  if (!device) {
    const credentialKey = `device:${hashFloorCredential(deviceCredential)}`;
    return { organizationId: null, accountKey: attemptKey(secret, null, credentialKey), ...client };
  }
  return {
    organizationId: device.organizationId,
    accountKey: attemptKey(secret, device.organizationId, `device:${device.id}`),
    device: { id: device.id, isRevoked: device.revokedAt !== null },
    ...client,
  };
}

/** What every step of one check needs: who asks, from where, and the customer's throttle. */
interface FloorCheckScope {
  organizationId: string;
  /** An enrolled device: a revoked one is refused before. */
  deviceId: string;
  secret: string;
  client: { ip: string; userAgent: string | null };
  throttle: Throttle;
}

/** Who is attempting: a known person under their login key, an unknown one under what was typed. */
function personSource(
  scope: FloorCheckScope,
  typed: FloorPerson,
  person: FloorPersonRow | null,
): AttemptSource {
  const loginKey = person?.loginKey ?? unknownPersonKey(typed);
  return {
    organizationId: scope.organizationId,
    accountKey: attemptKey(scope.secret, scope.organizationId, loginKey),
    device: { id: scope.deviceId, isRevoked: false },
    ...scope.client,
  };
}

/** The `ok` answer: a temporary PIN also carries the row that was verified, so only that row is used up. */
function acceptedResult(person: FloorPersonRow): FloorCheckResult {
  const mustChangePin = person.pinMustChange === true;
  return {
    status: 'ok',
    userId: person.userId,
    mustChangePin,
    ...(mustChangePin && person.pinIssuedAt !== null
      ? { temporaryPin: { issuedAt: person.pinIssuedAt, expiresAt: person.pinExpiresAt } }
      : {}),
  };
}

/** The PIN check proper, once the device is known and the way in is allowed. */
async function checkPerson(
  iam: Iam,
  scope: FloorCheckScope,
  input: FloorCheckInput,
): Promise<FloorCheckResult> {
  const personId = await findPersonUserId(iam, scope.organizationId, input.person);
  const person = await readFloorPerson(iam, scope.organizationId, personId);
  const source = personSource(scope, input.person, person);
  const attempt = await beginAttempt(iam.db, source, scope.throttle);
  let settled = false;
  const finish = async (result: Parameters<typeof finishAttempt>[3]): Promise<void> => {
    settled = true;
    await finishAttempt(iam.db, attempt.id, source, result);
  };
  try {
    const accepted = await pinIsAccepted({
      stored: { hash: person?.pinHash ?? null, expiresAt: person?.pinExpiresAt ?? null },
      typed: input.pin,
      throttled: attempt.throttled,
    });
    const userId = person?.userId ?? null;
    if (attempt.throttled) {
      await finish({ outcome: 'throttled', category: 'throttled', userId });
      return { status: 'wrong' };
    }
    if (!person) {
      await finish({ outcome: 'failure', category: unknownPersonCategory(input.person) });
      return { status: 'wrong' };
    }
    if (accepted !== 'accepted') {
      const category = accepted === 'expired' ? 'temporary-expired' : 'wrong-pin';
      await finish({ outcome: 'failure', category, userId });
      return { status: 'wrong' };
    }
    if (person.disabledAt !== null) {
      await finish({ outcome: 'failure', category: 'access-not-active', userId });
      return { status: 'access-not-active' };
    }
    // Not a login yet: the endpoint (IAM-F02) records the floor login when the session exists. The
    // row clears the earlier wrong guesses and is already delivered, so the drain writes no event.
    settled = true;
    await settleUnlock(iam.db, attempt.id, person.userId);
    return acceptedResult(person);
  } catch (error) {
    if (error instanceof HashPoolBusyError) {
      settled = true;
      await discardAttempt(iam.db, attempt.id);
      return { status: 'busy' };
    }
    throw error;
  } finally {
    if (!settled) {
      // An error before the answer: nothing was learnt, so it is not a guess.
      await discardAttempt(iam.db, attempt.id).catch(() => undefined);
    }
  }
}

/**
 * Checks a device, a person (badge, employee code or user id) and a PIN, and says who the person
 * is. It is a sign-in check and follows `checkUnlockPassword`: the attempt is written as a failure
 * before the PIN is checked (parallel guesses count each other) and settled on every exit, a
 * throttled attempt is not hashed, and a full hash pool is `busy` and the attempt is dropped.
 * Badge, code and tile attempts of one person share one counter, the one passwords use, because it
 * is keyed by the person's login key. An unknown badge, code or person is keyed by what was typed
 * and does the same reads and writes as a known one.
 */
export async function checkFloorCredential(
  iam: Iam,
  input: FloorCheckInput,
): Promise<FloorCheckResult> {
  const secret = (await iam.auth.$context).secret;
  const client = { ip: throttleAddress(input.client.ip), userAgent: input.client.userAgent };
  const device = await findDeviceByCredentialIncludingRevoked(iam.db, input.deviceCredential);
  const organizationId = device?.organizationId ?? NO_ORGANISATION;
  // The throttle is the customer's, as for passwords; the floor values are the mobile level's.
  const { throttle } = (await resolvePolicy(iam.db, organizationId, null)).values;
  const { floor } = (await resolvePolicy(iam.db, organizationId, 'mobile')).values;
  const deviceSource = deviceSourceOf({
    secret,
    device,
    deviceCredential: input.deviceCredential,
    client,
  });
  if (!device || device.revokedAt !== null) {
    // A revoked device is refused as an unknown one, but kept in the customer's log with the device it came from.
    return recordRefusal(iam, { source: deviceSource, throttle, category: 'unknown-device' });
  }
  const notAllowed = wayInRefusal(input.person, floor);
  if (notAllowed) {
    return recordRefusal(iam, { source: deviceSource, throttle, category: notAllowed });
  }
  // A tile is only for someone who signed in on this device lately, so no PIN is checked for any other id.
  if (
    'userId' in input.person &&
    !(await isRecentOnDevice(iam.db, {
      organizationId: device.organizationId,
      deviceId: device.id,
      userId: input.person.userId,
      window: floor.recentCount * RECENT_WINDOW_FACTOR,
    }))
  ) {
    return recordRefusal(iam, {
      source: deviceSource,
      throttle,
      category: 'recent-not-allowed',
    });
  }
  const scope = {
    organizationId: device.organizationId,
    deviceId: device.id,
    secret,
    client,
    throttle,
  };
  return checkPerson(iam, scope, input);
}
