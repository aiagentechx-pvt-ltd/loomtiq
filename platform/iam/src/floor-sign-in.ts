import { createHash, randomBytes } from 'node:crypto';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { generateRandomString } from 'better-auth/crypto';
import { and, eq, isNull } from 'drizzle-orm';
import * as z from 'zod';
import { floorPinTicketIdentifierPrefix } from './change-ticket.js';
import { clientAddress, PEER_HEADER, throttleAddress } from './client-address.js';
import type { IamDatabase } from './db.js';
import { endSessionsOnDevice } from './device-sessions.js';
import { checkFloorCredential, type FloorCheckResult, type FloorPerson } from './floor-check.js';
import { floorDeviceRead } from './floor-device-read.js';
import {
  findDeviceByCredential,
  findDeviceByCredentialIncludingRevoked,
  type FloorDevice,
} from './floor-device.js';
import { noteRecent } from './floor-recent.js';
import type { Iam } from './login.js';
import { PASSWORD_POLICY } from './password-policy.js';
import { floorDevice, login, pinCredential, session, user, verification } from './schema.js';
import { attemptKey, recordSuccess } from './sign-in-attempts.js';

/** One answer for every failure before the PIN is verified: an unknown device, badge, code or person, a bad body, a throttled attempt. */
const INVALID_FLOOR_SIGN_IN = {
  code: 'INVALID_LOGIN',
  message: 'The badge, employee code or PIN is not valid.',
} as const;

/** Said only after the PIN is verified, as the password sign-in does. */
const ACCESS_NOT_ACTIVE = {
  code: 'ACCESS_NOT_ACTIVE',
  message: 'This access is not active.',
} as const;

const BUSY = {
  code: 'SERVER_BUSY',
  message: 'The service is busy. Try again in a moment.',
} as const;

/** The ticket of a temporary PIN. Its own prefix, so the password change can never redeem it. */
const PIN_CHANGE_TICKET_BYTES = 32;
/** Better Auth's own session token: 32 letters and digits. */
const SESSION_TOKEN_LENGTH = 32;
const MILLISECONDS_PER_SECOND = 1000;

const CREDENTIAL_MAX_LENGTH = 200;
const PIN_MAX_LENGTH = 64;
/** A signed authorisation query is a few hundred characters; this is far above any real one. */
const OAUTH_QUERY_MAX_LENGTH = 4096;

const credentialText = z.string().min(1).max(CREDENTIAL_MAX_LENGTH);

/**
 * The A1.2 body. `badgeToken` is the `lq1.` QR text of `issueBadge`, `employeeCode` the code (typed,
 * or read from a badge that carries it, ADR-0023 A1.6), and `userId` a tile from the device's recent
 * list: exactly one of the three, passed to `checkFloorCredential` as it is. `oauth_query` is the
 * signed query of the authorisation request; without it a sign-in would give a session and no code.
 */
const floorSignInBody = z.object({
  deviceCredential: credentialText,
  badgeToken: credentialText.optional(),
  employeeCode: credentialText.optional(),
  userId: credentialText.optional(),
  pin: z.string().min(1).max(PIN_MAX_LENGTH),
  oauth_query: z.string().min(1).max(OAUTH_QUERY_MAX_LENGTH),
});

type FloorSignInBody = z.infer<typeof floorSignInBody>;

export interface FloorSignInOptions {
  /** The strict provider and its database. Called per request, so it may be given before the provider exists. */
  iam: () => Iam;
  /** The native client: the only one whose authorisation requests this endpoint finishes. */
  nativeClientId: string;
  trustedProxyHops: number;
}

/** The person the body names, or null unless it names exactly one way. */
function personOf(body: FloorSignInBody): FloorPerson | null {
  const named: FloorPerson[] = [];
  if (body.badgeToken !== undefined) {
    named.push({ badgeToken: body.badgeToken });
  }
  if (body.employeeCode !== undefined) {
    named.push({ employeeCode: body.employeeCode });
  }
  if (body.userId !== undefined) {
    named.push({ userId: body.userId });
  }
  const [only] = named;
  return named.length === 1 && only ? only : null;
}

/** The provider has checked the query's signature already; this says it was started by the native client. */
function startedByClient(oauthQuery: string, clientId: string): boolean {
  return new URLSearchParams(oauthQuery).get('client_id') === clientId;
}

/** The stored key is a hash, so a read of the table does not give out a usable ticket. */
function pinTicketIdentifier(ticket: string): string {
  return `${floorPinTicketIdentifierPrefix}${createHash('sha256').update(ticket).digest('hex')}`;
}

/**
 * A ticket belongs to one person, one device and one issue of the PIN (its `issued_at`), so a
 * reissued or changed PIN voids every older ticket. It starts with the user id, so `revokeUser`
 * finds it by that prefix.
 */
function pinTicketValue(userId: string, deviceId: string, pinIssuedAt: Date): string {
  return `${userId}:${deviceId}:${pinIssuedAt.getTime()}`;
}

/** What a ticket value holds, or null for one this file did not write. */
function parsePinTicketValue(value: string) {
  const [userId, deviceId, issuedAtMillis, ...rest] = value.split(':');
  const millis = Number(issuedAtMillis);
  if (!userId || !deviceId || rest.length > 0 || !Number.isInteger(millis)) {
    return null;
  }
  return { userId, deviceId, pinIssuedAt: millis };
}

/**
 * The person and device of a PIN change ticket that is still good: stored, not expired, and of the
 * PIN the person holds now. Null otherwise. IAM-F03 redeems the ticket; it still checks the login
 * and the device itself.
 */
export async function readPinChangeTicket(
  db: IamDatabase,
  ticket: string,
): Promise<{ userId: string; deviceId: string } | null> {
  const [stored] = await db
    .select({ value: verification.value, expiresAt: verification.expiresAt })
    .from(verification)
    .where(eq(verification.identifier, pinTicketIdentifier(ticket)));
  const bound = stored ? parsePinTicketValue(stored.value) : null;
  if (!stored || !bound || stored.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  const [pin] = await db
    .select({ issuedAt: pinCredential.issuedAt })
    .from(pinCredential)
    .where(eq(pinCredential.userId, bound.userId));
  if (pin?.issuedAt.getTime() !== bound.pinIssuedAt) {
    return null;
  }
  return { userId: bound.userId, deviceId: bound.deviceId };
}

function refuse(): never {
  throw APIError.from('UNAUTHORIZED', INVALID_FLOOR_SIGN_IN);
}

/** Who signs in, with what was needed to say so. */
interface SigningIn {
  device: FloorDevice;
  userId: string;
  client: { ip: string; userAgent: string | null };
}

/**
 * In one transaction: stamps the device as seen, ends every session on it (the previous person's,
 * with their tokens) and creates the new one, so a device never holds two people and a failure
 * leaves the previous person signed in. The person's active login is share-locked first, so a
 * disable in between refuses this one (null), or waits and then ends the new session. The device
 * row is locked next, so two sign-ins on one device run one after the other and a revoke in
 * between refuses this one (null).
 */
async function startDeviceSession(
  db: IamDatabase,
  signingIn: SigningIn,
  expiresInSeconds: number,
): Promise<typeof session.$inferSelect | null> {
  const { device, userId, client } = signingIn;
  return db.transaction(async (tx) => {
    const now = new Date();
    const [active] = await tx
      .select({ userId: login.userId })
      .from(login)
      .where(
        and(
          eq(login.organizationId, device.organizationId),
          eq(login.userId, userId),
          isNull(login.disabledAt),
        ),
      )
      .for('share');
    if (!active) {
      return null;
    }
    const [held] = await tx
      .update(floorDevice)
      .set({ lastSeenAt: now })
      .where(
        and(
          eq(floorDevice.organizationId, device.organizationId),
          eq(floorDevice.id, device.id),
          isNull(floorDevice.revokedAt),
        ),
      )
      .returning({ id: floorDevice.id });
    if (!held) {
      return null;
    }
    await endSessionsOnDevice(tx, { organizationId: device.organizationId, deviceId: device.id });
    // Better Auth's own `createSession` writes outside this transaction, so the row is made here,
    // with the same fields it would set.
    const [created] = await tx
      .insert(session)
      .values({
        token: generateRandomString(SESSION_TOKEN_LENGTH, 'a-z', 'A-Z', '0-9'),
        userId,
        deviceId: device.id,
        keepSignedIn: false,
        ipAddress: client.ip,
        userAgent: client.userAgent ?? '',
        expiresAt: new Date(now.getTime() + expiresInSeconds * MILLISECONDS_PER_SECOND),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return created ?? null;
  });
}

/** The person's user row and login key in the device's organisation. */
async function readSignedInPerson(db: IamDatabase, organizationId: string, userId: string) {
  const [found] = await db
    .select({ user, loginKey: login.loginKey })
    .from(login)
    .innerJoin(user, eq(user.id, login.userId))
    .where(and(eq(login.organizationId, organizationId), eq(login.userId, userId)));
  return found ?? null;
}

type FloorContext = Parameters<typeof setSessionCookie>[0];

/**
 * With no address to tell (the server always sets the peer), the device's customer shares one
 * bucket: never one that spans customers.
 */
async function noAddressBucket(db: IamDatabase, deviceCredential: string): Promise<string> {
  const device = await findDeviceByCredentialIncludingRevoked(db, deviceCredential);
  return `unknown:${device?.organizationId ?? 'none'}`;
}

/** The checked body, the person it names and the client, or the generic 401. */
async function readRequest(ctx: FloorContext, db: IamDatabase, options: FloorSignInOptions) {
  const parsed = floorSignInBody.safeParse(ctx.body);
  if (!parsed.success) {
    return refuse();
  }
  const person = personOf(parsed.data);
  if (!person || !startedByClient(parsed.data.oauth_query, options.nativeClientId)) {
    return refuse();
  }
  const headers = ctx.request?.headers ?? ctx.headers;
  const address = clientAddress({
    forwardedFor: headers?.get('x-forwarded-for'),
    peer: headers?.get(PEER_HEADER),
    hops: options.trustedProxyHops,
  });
  const client = {
    ip: address ?? (await noAddressBucket(db, parsed.data.deviceCredential)),
    userAgent: headers?.get('user-agent') ?? null,
  };
  return { body: parsed.data, person, client };
}

/** The person the check accepted, or the answer for a refusal. */
function acceptedPerson(checked: FloorCheckResult): { userId: string; mustChangePin: boolean } {
  if (checked.status === 'busy') {
    throw APIError.from('SERVICE_UNAVAILABLE', BUSY);
  }
  if (checked.status === 'access-not-active') {
    throw APIError.from('FORBIDDEN', ACCESS_NOT_ACTIVE);
  }
  if (checked.status === 'wrong') {
    return refuse();
  }
  return { userId: checked.userId, mustChangePin: checked.mustChangePin };
}

/** A short-lived ticket for setting the PIN (IAM-F03), bound to the person, the device and this PIN. */
async function issuePinChangeTicket(
  ctx: FloorContext,
  db: IamDatabase,
  signingIn: { device: FloorDevice; userId: string },
): Promise<string> {
  const { device, userId } = signingIn;
  const [pin] = await db
    .select({ issuedAt: pinCredential.issuedAt })
    .from(pinCredential)
    .where(
      and(
        eq(pinCredential.organizationId, device.organizationId),
        eq(pinCredential.userId, userId),
      ),
    );
  if (!pin) {
    return refuse();
  }
  const ticket = randomBytes(PIN_CHANGE_TICKET_BYTES).toString('base64url');
  await ctx.context.internalAdapter.createVerificationValue({
    identifier: pinTicketIdentifier(ticket),
    value: pinTicketValue(userId, device.id, pin.issuedAt),
    expiresAt: new Date(Date.now() + PASSWORD_POLICY.changeTicketTtlMs),
  });
  return ticket;
}

/** Starts the device session, notes the person on the device, records the login, and sets the cookie. */
async function finishSignIn(ctx: FloorContext, db: IamDatabase, signingIn: SigningIn) {
  const { device, userId, client } = signingIn;
  const signedIn = await readSignedInPerson(db, device.organizationId, userId);
  if (!signedIn) {
    return refuse();
  }
  const created = await startDeviceSession(db, signingIn, ctx.context.sessionConfig.expiresIn);
  if (!created) {
    return refuse();
  }
  // The check settled its attempt as delivered; this is the floor login the audit log receives.
  // Recorded first: the session exists now, so the login is audited even if noting it fails.
  await recordSuccess(
    db,
    {
      organizationId: device.organizationId,
      accountKey: attemptKey(ctx.context.secret, device.organizationId, signedIn.loginKey),
      ip: throttleAddress(client.ip),
      userAgent: client.userAgent,
      deviceId: device.id,
    },
    userId,
  );
  await noteRecent(db, { organizationId: device.organizationId, deviceId: device.id, userId });
  await setSessionCookie(ctx, { session: created, user: signedIn.user });
}

async function signInAtFloor(ctx: FloorContext, db: IamDatabase, options: FloorSignInOptions) {
  ctx.setHeader('Cache-Control', 'no-store');
  const { body, person, client } = await readRequest(ctx, db, options);
  const accepted = acceptedPerson(
    await checkFloorCredential(options.iam(), {
      deviceCredential: body.deviceCredential,
      person,
      pin: body.pin,
      client,
    }),
  );
  // Revoked since the check: refused like any unknown device.
  const device = await findDeviceByCredential(db, body.deviceCredential);
  if (!device) {
    return refuse();
  }
  if (accepted.mustChangePin) {
    // No session and no ending of the previous person's: the PIN is set first (IAM-F03).
    const changeTicket = await issuePinChangeTicket(ctx, db, { device, userId: accepted.userId });
    return ctx.json({ mustChangePin: true, changeTicket });
  }
  await finishSignIn(ctx, db, { device, userId: accepted.userId, client });
  return ctx.json({ redirect: false, user: { id: accepted.userId } });
}

/**
 * Sign-in at an enrolled floor device with a badge, an employee code or a recent tile, and a PIN
 * (ADR-0023 A1.2). It finishes the native client's authorisation request: like the employee-code
 * sign-in it ends in `setSessionCookie`, and the provider's hooks answer with the custom-scheme
 * redirect and its code. The device credential only proves the device here; it never reaches the
 * token endpoint (A1.3). The PIN, the badge, the code and the credential are never logged.
 */
export function floorSignIn(db: IamDatabase, options: FloorSignInOptions): BetterAuthPlugin {
  return {
    id: 'floor-sign-in',
    endpoints: {
      signInFloor: createAuthEndpoint(
        '/sign-in/floor',
        {
          method: 'POST',
          // Parsed in the handler, so a bad body is the same 401 as a wrong PIN, not a 400 that says which field.
          body: z.record(z.string(), z.unknown()),
        },
        (ctx) => signInAtFloor(ctx, db, options),
      ),
      readFloorDevice: floorDeviceRead(db, { trustedProxyHops: options.trustedProxyHops }),
    },
  };
}
