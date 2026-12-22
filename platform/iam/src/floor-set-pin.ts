import { APIError } from 'better-auth/api';
import { and, eq } from 'drizzle-orm';
import * as z from 'zod';
import { throttleAddress } from './client-address.js';
import type { IamDatabase } from './db.js';
import { deviceSourceOf, NO_ORGANISATION, recordRefusal } from './floor-check.js';
import { findDeviceByCredentialIncludingRevoked } from './floor-device.js';
import { pinTicketIdentifier, readPinChangeTicket } from './floor-pin-ticket.js';
import {
  ACCESS_NOT_ACTIVE,
  BUSY,
  credentialText,
  finishSignIn,
  OAUTH_QUERY_MAX_LENGTH,
  PIN_MAX_LENGTH,
  readSignedInPerson,
  requestOrigin,
  startedByClient,
  type FloorContext,
  type FloorSignInOptions,
  type SigningIn,
} from './floor-session.js';
import { HashPoolBusyError } from './password-hash.js';
import { PinError, setPin, type SetPinInput } from './pin.js';
import { resolvePolicy } from './policy.js';
import { login, verification } from './schema.js';
import {
  attemptKey,
  beginAttempt,
  discardAttempt,
  finishAttempt,
  type AttemptSource,
} from './sign-in-attempts.js';

/** One answer for everything wrong with a set-PIN request before the PIN is judged: a bad body, an unknown or revoked device, a bad ticket, a used PIN, a throttled attempt. */
const PIN_CHANGE_EXPIRED = {
  code: 'CHANGE_EXPIRED',
  message: 'The temporary PIN has been used or has run out. Ask for a new one.',
} as const;

/** What a refused new PIN says: the ticket holder may know which rule it broke, and the ticket stays valid. */
const NEW_PIN_REFUSALS = {
  'wrong-length': { code: 'PIN_WRONG_LENGTH', message: 'The PIN is not the length required.' },
  'same-as-temporary': {
    code: 'PIN_SAME_AS_TEMPORARY',
    message: 'The new PIN must differ from the temporary one.',
  },
  'too-simple': {
    code: 'PIN_TOO_SIMPLE',
    message: 'The PIN must not be one repeated digit or a plain run such as 1234.',
  },
} as const;

const RATE_LIMITED = {
  code: 'RATE_LIMITED',
  message: 'Too many requests. Try again in a minute.',
} as const;

const RETRY_AFTER_SECONDS = '60';

/** The limiter's key for a client with no address. */
const NO_ADDRESS_KEY = 'unknown:floor-set-pin';

/** The set-PIN body: the ticket the temporary PIN gave, the device that holds it, and the new PIN. */
const setPinBody = z.object({
  deviceCredential: credentialText,
  changeTicket: credentialText,
  newPin: z.string().min(1).max(PIN_MAX_LENGTH),
  oauth_query: z.string().min(1).max(OAUTH_QUERY_MAX_LENGTH),
});

function refusePinChange(): never {
  throw APIError.from('UNAUTHORIZED', PIN_CHANGE_EXPIRED);
}

/** The answer for a PIN that broke a rule, or null for any other refusal. */
function ruleRefusal(error: PinError) {
  const { code } = error;
  return code === 'wrong-length' || code === 'same-as-temporary' || code === 'too-simple'
    ? NEW_PIN_REFUSALS[code]
    : null;
}

type AttemptResult = Parameters<typeof finishAttempt>[3];

/** How a refused set-PIN request leaves its attempt: a failure, or not counted at all. */
interface AttemptOutcomes {
  settle: (result: AttemptResult) => Promise<void>;
  forget: () => Promise<void>;
}

/**
 * Sets the PIN. A PIN of the wrong length or a weak one is a typo that costs no hashing: its
 * attempt is dropped, so it never counts toward the throttle, and it is thrown as its 400. The
 * same PIN as the temporary one costs a hash check, which only runs after the throttle has let the
 * attempt through, so it is a counted failure of its own category. A ticket or PIN that is no longer
 * pending is settled as a failure and thrown as the one 401.
 */
async function storeNewPin(
  db: IamDatabase,
  input: SetPinInput,
  outcomes: AttemptOutcomes,
): Promise<void> {
  try {
    await setPin(db, input);
  } catch (error) {
    if (error instanceof HashPoolBusyError) {
      throw APIError.from('SERVICE_UNAVAILABLE', BUSY);
    }
    if (!(error instanceof PinError)) {
      throw error;
    }
    const rule = ruleRefusal(error);
    if (rule) {
      await (error.code === 'same-as-temporary'
        ? outcomes.settle({
            outcome: 'failure',
            category: 'same-as-temporary-pin',
            userId: input.userId,
          })
        : outcomes.forget());
      throw APIError.from('BAD_REQUEST', rule);
    }
    await outcomes.settle({
      outcome: 'failure',
      category: 'temporary-expired',
      userId: input.userId,
    });
    throw APIError.from('UNAUTHORIZED', PIN_CHANGE_EXPIRED);
  }
}

/** A login row that is gone is `missing`, not `disabled`: it gets the generic refusal. */
async function loginStateOf(
  db: IamDatabase,
  signingIn: { organizationId: string; userId: string },
): Promise<'active' | 'disabled' | 'missing'> {
  const [found] = await db
    .select({ disabledAt: login.disabledAt })
    .from(login)
    .where(
      and(eq(login.organizationId, signingIn.organizationId), eq(login.userId, signingIn.userId)),
    );
  if (!found) {
    return 'missing';
  }
  return found.disabledAt === null ? 'active' : 'disabled';
}

/**
 * The request's device and client, or the one refusal. The limit runs before any database work. An
 * unknown or revoked device is recorded as an `unknown-device` refusal, as the sign-in check does,
 * under its customer when it has one.
 */
async function readSetPinRequest(
  ctx: FloorContext,
  db: IamDatabase,
  context: { options: FloorSignInOptions; allow: (key: string) => boolean },
) {
  const { options, allow } = context;
  const { address, userAgent } = requestOrigin(ctx, options);
  // A client with no address (the server always sets the peer) shares one bucket.
  if (!allow(address === null ? NO_ADDRESS_KEY : throttleAddress(address))) {
    throw new APIError('TOO_MANY_REQUESTS', RATE_LIMITED, {
      'Cache-Control': 'no-store',
      'Retry-After': RETRY_AFTER_SECONDS,
    });
  }
  const parsed = setPinBody.safeParse(ctx.body);
  if (!parsed.success || !startedByClient(parsed.data.oauth_query, options.nativeClientId)) {
    return refusePinChange();
  }
  const body = parsed.data;
  const device = await findDeviceByCredentialIncludingRevoked(db, body.deviceCredential);
  const client = {
    ip: address ?? `unknown:${device?.organizationId ?? 'none'}`,
    userAgent,
  };
  if (!device || device.revokedAt !== null) {
    const source = deviceSourceOf({
      secret: ctx.context.secret,
      device,
      deviceCredential: body.deviceCredential,
      client: { ip: throttleAddress(client.ip), userAgent },
    });
    const { throttle } = (await resolvePolicy(db, device?.organizationId ?? NO_ORGANISATION, null))
      .values;
    await recordRefusal(options.iam(), { source, throttle, category: 'unknown-device' });
    return refusePinChange();
  }
  return { body, device, client };
}

/** The attempt's source: the ticket's person under their login key, or the device when the ticket names no one. */
async function pinChangeSource(
  ctx: FloorContext,
  db: IamDatabase,
  signingIn: Omit<SigningIn, 'userId'> & { userId: string | null },
): Promise<AttemptSource> {
  const { device, userId, client } = signingIn;
  const person = userId ? await readSignedInPerson(db, device.organizationId, userId) : null;
  return {
    organizationId: device.organizationId,
    accountKey: attemptKey(
      ctx.context.secret,
      device.organizationId,
      person?.loginKey ?? `device:${device.id}`,
    ),
    ip: throttleAddress(client.ip),
    userAgent: client.userAgent,
    deviceId: device.id,
  };
}

/**
 * The second step of a temporary PIN: the ticket and a new PIN of the person's own start the
 * session. Every request is a sign-in attempt, written before the ticket is judged, so the throttle
 * counts it; a throttled one does no hashing. A bad ticket, device or body is one answer. A PIN that
 * breaks a rule is a 400, is not counted, and leaves the ticket valid; a disabled login is a 403.
 */
export async function setPinAtFloor(
  ctx: FloorContext,
  db: IamDatabase,
  context: { options: FloorSignInOptions; allow: (key: string) => boolean },
) {
  ctx.setHeader('Cache-Control', 'no-store');
  const { body, device, client } = await readSetPinRequest(ctx, db, context);
  const ticket = await readPinChangeTicket(db, device.organizationId, body.changeTicket);
  const holder = ticket?.deviceId === device.id ? ticket : null;
  const source = await pinChangeSource(ctx, db, { device, userId: holder?.userId ?? null, client });
  const { throttle } = (await resolvePolicy(db, device.organizationId, null)).values;
  const attempt = await beginAttempt(db, source, throttle);
  let settled = false;
  const settle = async (result: AttemptResult): Promise<void> => {
    settled = true;
    await finishAttempt(db, attempt.id, source, result);
  };
  const forget = async (): Promise<void> => {
    settled = true;
    await discardAttempt(db, attempt.id);
  };
  try {
    if (attempt.throttled) {
      await settle({ outcome: 'throttled', category: 'throttled' });
      return refusePinChange();
    }
    if (!holder) {
      await settle({ outcome: 'failure', category: 'temporary-expired' });
      return refusePinChange();
    }
    const person = { organizationId: device.organizationId, userId: holder.userId };
    const loginState = await loginStateOf(db, person);
    if (loginState === 'missing') {
      await settle({ outcome: 'failure', category: 'temporary-expired' });
      return refusePinChange();
    }
    if (loginState === 'disabled') {
      await settle({ outcome: 'failure', category: 'access-not-active', userId: holder.userId });
      throw APIError.from('FORBIDDEN', ACCESS_NOT_ACTIVE);
    }
    await storeNewPin(
      db,
      { ...person, pin: body.newPin, pinIssuedAt: holder.pinIssuedAt },
      { settle, forget },
    );
    // The attempt is not a guess: the login is recorded once the session exists.
    await forget();
    await db
      .delete(verification)
      .where(eq(verification.identifier, pinTicketIdentifier(body.changeTicket)));
    await finishSignIn(ctx, db, { device, userId: holder.userId, client });
    return ctx.json({ redirect: false, user: { id: holder.userId } });
  } finally {
    if (!settled) {
      await discardAttempt(db, attempt.id).catch(() => undefined);
    }
  }
}
