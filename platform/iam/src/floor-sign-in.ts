import { randomBytes } from 'node:crypto';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { and, eq, isNull } from 'drizzle-orm';
import * as z from 'zod';
import type { IamDatabase } from './db.js';
import {
  checkFloorCredential,
  type FloorCheckResult,
  type FloorPerson,
  type VerifiedTemporaryPin,
} from './floor-check.js';
import { floorActivity, FLOOR_ACTIVITY_PATH } from './floor-activity.js';
import { floorDeviceRead } from './floor-device-read.js';
import {
  findDeviceByCredential,
  findDeviceByCredentialIncludingRevoked,
  type FloorDevice,
} from './floor-device.js';
import {
  PIN_CHANGE_TICKET_BYTES,
  pinTicketIdentifier,
  pinTicketValue,
} from './floor-pin-ticket.js';
import {
  ACCESS_NOT_ACTIVE,
  BUSY,
  credentialText,
  finishSignIn,
  OAUTH_QUERY_MAX_LENGTH,
  PIN_MAX_LENGTH,
  refuse,
  requestOrigin,
  startedByClient,
  type FloorContext,
  type FloorSignInOptions,
} from './floor-session.js';
import { setPinAtFloor } from './floor-set-pin.js';
import {
  createFloorSignInLimit,
  FLOOR_SET_PIN_PATH,
  FLOOR_SIGN_IN_PATH,
  type FloorSignInLimit,
} from './floor-sign-in-limit.js';
import { withoutLibraryLimit } from './library-limit.js';
import { PASSWORD_POLICY } from './password-policy.js';
import { pinCredential, verification } from './schema.js';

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

interface FloorSignInContext {
  options: FloorSignInOptions;
  limit: FloorSignInLimit;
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

/** The checked body, the person it names and the client, or the generic 401; past a limit, the 429. */
async function readRequest(ctx: FloorContext, db: IamDatabase, context: FloorSignInContext) {
  const { options, limit } = context;
  const parsed = floorSignInBody.safeParse(ctx.body);
  if (!parsed.success) {
    return refuse();
  }
  const person = personOf(parsed.data);
  if (!person || !startedByClient(parsed.data.oauth_query, options.nativeClientId)) {
    return refuse();
  }
  const { address, userAgent } = requestOrigin(ctx, options);
  const device = await findDeviceByCredentialIncludingRevoked(db, parsed.data.deviceCredential);
  // Before the check writes its attempt: a request that came too soon is no wrong PIN.
  await limit.check({ device, address });
  const client = {
    // With no address to tell (the server always sets the peer), the device's customer shares one
    // bucket: never one that spans customers.
    ip: address ?? `unknown:${device?.organizationId ?? 'none'}`,
    userAgent,
  };
  return { body: parsed.data, person, client };
}

/** The person the check accepted, or the answer for a refusal. */
function acceptedPerson(checked: FloorCheckResult) {
  if (checked.status === 'busy') {
    throw APIError.from('SERVICE_UNAVAILABLE', BUSY);
  }
  if (checked.status === 'access-not-active') {
    throw APIError.from('FORBIDDEN', ACCESS_NOT_ACTIVE);
  }
  if (checked.status === 'wrong') {
    return refuse();
  }
  return checked;
}

/**
 * The expiry of a temporary PIN that has been used for its ticket. A fixed past instant, not "now",
 * so no clock can treat the PIN as live again and its sign-in is refused as expired.
 */
const USED_UP = new Date(0);

/**
 * A short-lived ticket for setting the PIN (`setPinAtFloor`), bound to the person, the device and
 * this PIN. In one transaction the verified temporary row, and only that row (its `issued_at` and
 * `expires_at` are matched), is marked used up and the ticket is written. A second sign-in or a
 * reissue in between matches no row, so it cannot make a second ticket or burn a newer PIN, and a
 * failed write leaves the temporary PIN usable. The ticket row is written here and not through Better Auth's
 * adapter, which cannot join a transaction (the session of `startDeviceSession` is the precedent).
 */
async function issuePinChangeTicket(
  db: IamDatabase,
  signingIn: { device: FloorDevice; userId: string; temporaryPin: VerifiedTemporaryPin },
): Promise<string> {
  const { device, userId, temporaryPin } = signingIn;
  const now = new Date();
  const ticket = randomBytes(PIN_CHANGE_TICKET_BYTES).toString('base64url');
  const issued = await db.transaction(async (tx) => {
    const [used] = await tx
      .update(pinCredential)
      .set({ expiresAt: USED_UP })
      .where(
        and(
          eq(pinCredential.organizationId, device.organizationId),
          eq(pinCredential.userId, userId),
          eq(pinCredential.mustChange, true),
          eq(pinCredential.issuedAt, temporaryPin.issuedAt),
          temporaryPin.expiresAt === null
            ? isNull(pinCredential.expiresAt)
            : eq(pinCredential.expiresAt, temporaryPin.expiresAt),
        ),
      )
      .returning({ userId: pinCredential.userId });
    if (!used) {
      return false;
    }
    await tx.insert(verification).values({
      identifier: pinTicketIdentifier(ticket),
      value: pinTicketValue(userId, device.id, temporaryPin.issuedAt),
      expiresAt: new Date(now.getTime() + PASSWORD_POLICY.changeTicketTtlMs),
      createdAt: now,
      updatedAt: now,
    });
    return true;
  });
  return issued ? ticket : refuse();
}

async function signInAtFloor(ctx: FloorContext, db: IamDatabase, context: FloorSignInContext) {
  ctx.setHeader('Cache-Control', 'no-store');
  const { body, person, client } = await readRequest(ctx, db, context);
  const accepted = acceptedPerson(
    await checkFloorCredential(context.options.iam(), {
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
    const { temporaryPin } = accepted;
    if (!temporaryPin) {
      return refuse();
    }
    // No session and no ending of the previous person's: the PIN is set first (`setPinAtFloor`).
    const changeTicket = await issuePinChangeTicket(db, {
      device,
      userId: accepted.userId,
      temporaryPin,
    });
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
  // Made once for the plugin's life: a limit made per request would count nothing.
  const { trustedProxyHops } = options;
  const signInLimit = createFloorSignInLimit(db, { path: FLOOR_SIGN_IN_PATH, trustedProxyHops });
  const setPinLimit = createFloorSignInLimit(db, { path: FLOOR_SET_PIN_PATH, trustedProxyHops });
  return {
    id: 'floor-sign-in',
    onRequest: async (request) =>
      signInLimit.refuseFlood(request) ?? setPinLimit.refuseFlood(request),
    endpoints: {
      signInFloor: createAuthEndpoint(
        FLOOR_SIGN_IN_PATH,
        {
          method: 'POST',
          // Parsed in the handler, so a bad body is the same 401 as a wrong PIN, not a 400 that says which field.
          body: z.record(z.string(), z.unknown()),
        },
        (ctx) => signInAtFloor(ctx, db, { options, limit: signInLimit }),
      ),
      setFloorPin: createAuthEndpoint(
        FLOOR_SET_PIN_PATH,
        {
          method: 'POST',
          // Parsed in the handler, so a bad body is the same 401 as a used-up ticket.
          body: z.record(z.string(), z.unknown()),
        },
        (ctx) => setPinAtFloor(ctx, db, { options, limit: setPinLimit }),
      ),
      readFloorDevice: floorDeviceRead(db, { trustedProxyHops }),
      reportFloorActivity: floorActivity(db, { trustedProxyHops }),
    },
    rateLimit: [
      withoutLibraryLimit(FLOOR_SIGN_IN_PATH),
      withoutLibraryLimit(FLOOR_SET_PIN_PATH),
      withoutLibraryLimit(FLOOR_ACTIVITY_PATH),
    ],
  };
}
