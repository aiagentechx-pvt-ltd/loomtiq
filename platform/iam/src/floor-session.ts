import { APIError } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { generateRandomString } from 'better-auth/crypto';
import { and, eq, isNull } from 'drizzle-orm';
import * as z from 'zod';
import { clientAddress, PEER_HEADER, throttleAddress } from './client-address.js';
import type { IamDatabase } from './db.js';
import { endSessionsOnDevice } from './device-sessions.js';
import type { FloorDevice } from './floor-device.js';
import { noteRecent } from './floor-recent.js';
import type { Iam } from './login.js';
import { resolvePolicy } from './policy.js';
import { floorDevice, login, session, user } from './schema.js';
import { attemptKey, recordSuccess } from './sign-in-attempts.js';

/** One answer for every failure before the PIN is verified: an unknown device, badge, code or person, a bad body, a throttled attempt. */
const INVALID_FLOOR_SIGN_IN = {
  code: 'INVALID_LOGIN',
  message: 'The badge, employee code or PIN is not valid.',
} as const;

/** Said only after the PIN is verified, as the password sign-in does. */
export const ACCESS_NOT_ACTIVE = {
  code: 'ACCESS_NOT_ACTIVE',
  message: 'This access is not active.',
} as const;

export const BUSY = {
  code: 'SERVER_BUSY',
  message: 'The service is busy. Try again in a moment.',
} as const;

/** Better Auth's own session token: 32 letters and digits. */
const SESSION_TOKEN_LENGTH = 32;
const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

const CREDENTIAL_MAX_LENGTH = 200;
export const PIN_MAX_LENGTH = 64;
/** A signed authorisation query is a few hundred characters; this is far above any real one. */
export const OAUTH_QUERY_MAX_LENGTH = 4096;

export const credentialText = z.string().min(1).max(CREDENTIAL_MAX_LENGTH);

export interface FloorSignInOptions {
  /** The strict provider and its database. Called per request, so it may be given before the provider exists. */
  iam: () => Iam;
  /** The native client: the only one whose authorisation requests this endpoint finishes. */
  nativeClientId: string;
  trustedProxyHops: number;
}

/** The provider has checked the query's signature already; this says it was started by the native client. */
export function startedByClient(oauthQuery: string, clientId: string): boolean {
  return new URLSearchParams(oauthQuery).get('client_id') === clientId;
}

export function refuse(): never {
  throw APIError.from('UNAUTHORIZED', INVALID_FLOOR_SIGN_IN);
}

/** Who signs in, with what was needed to say so. */
export interface SigningIn {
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
  absoluteHours: number,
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
    // with the same fields it would set. The end is the policy's absolute limit; nothing moves it.
    const [created] = await tx
      .insert(session)
      .values({
        token: generateRandomString(SESSION_TOKEN_LENGTH, 'a-z', 'A-Z', '0-9'),
        userId,
        deviceId: device.id,
        keepSignedIn: false,
        ipAddress: client.ip,
        userAgent: client.userAgent ?? '',
        expiresAt: new Date(now.getTime() + absoluteHours * MILLISECONDS_PER_HOUR),
        createdAt: now,
        updatedAt: now,
        lastActiveAt: now,
      })
      .returning();
    return created ?? null;
  });
}

/** The person's user row and login key in the device's organisation. */
export async function readSignedInPerson(db: IamDatabase, organizationId: string, userId: string) {
  const [found] = await db
    .select({ user, loginKey: login.loginKey })
    .from(login)
    .innerJoin(user, eq(user.id, login.userId))
    .where(and(eq(login.organizationId, organizationId), eq(login.userId, userId)));
  return found ?? null;
}

export type FloorContext = Parameters<typeof setSessionCookie>[0];

/** The client address as the sign-in throttle reads it (null when there is none), and its user agent. */
export function requestOrigin(
  ctx: FloorContext,
  options: Pick<FloorSignInOptions, 'trustedProxyHops'>,
) {
  const headers = ctx.request?.headers ?? ctx.headers;
  const address = clientAddress({
    forwardedFor: headers?.get('x-forwarded-for'),
    peer: headers?.get(PEER_HEADER),
    hops: options.trustedProxyHops,
  });
  return { address, userAgent: headers?.get('user-agent') ?? null };
}

/** Starts the device session, notes the person on the device, records the login, and sets the cookie. */
export async function finishSignIn(ctx: FloorContext, db: IamDatabase, signingIn: SigningIn) {
  const { device, userId, client } = signingIn;
  const signedIn = await readSignedInPerson(db, device.organizationId, userId);
  if (!signedIn) {
    return refuse();
  }
  const { values } = await resolvePolicy(db, device.organizationId, 'mobile');
  const created = await startDeviceSession(db, signingIn, values.absoluteHours);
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
      device: { id: device.id, isRevoked: false },
    },
    userId,
  );
  await noteRecent(db, { organizationId: device.organizationId, deviceId: device.id, userId });
  await setSessionCookie(ctx, { session: created, user: signedIn.user });
}
