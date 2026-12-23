import { APIError, createAuthEndpoint } from 'better-auth/api';
import * as z from 'zod';
import { clientAddress, PEER_HEADER, throttleAddress } from './client-address.js';
import type { IamDatabase } from './db.js';
import { findDeviceByCredential, type FloorDevice } from './floor-device.js';
import { listRecent, type RecentPerson } from './floor-recent.js';
import { resolvePolicy } from './policy.js';
import type { PolicyValues } from './policy-values.js';
import { createRequestLimiter } from './public-sign-in.js';

/** One answer for an unknown device, a revoked one and a bad body, so none can be told apart. */
const INVALID_FLOOR_DEVICE = {
  code: 'INVALID_DEVICE',
  message: 'This device is not enrolled.',
} as const;

const RATE_LIMITED = {
  code: 'RATE_LIMITED',
  message: 'Too many requests. Try again in a minute.',
} as const;

/** The limiter's window, in seconds, said to a refused client. */
const RETRY_AFTER_SECONDS = '60';

const CREDENTIAL_MAX_LENGTH = 200;

const floorDeviceReadBody = z.object({
  deviceCredential: z.string().min(1).max(CREDENTIAL_MAX_LENGTH),
});

/** What an enrolled floor device reads before anyone signs in: its place, its policy and its recent people. */
export interface FloorDeviceAnswer {
  locationLabel: string | null;
  branchId: string;
  pinLength: number;
  codePinAllowed: boolean;
  idleMinutes: number;
  absoluteHours: number;
  /** The app warns this many seconds before it signs the person out. */
  warnSeconds: number;
  recent: RecentPerson[];
}

/**
 * Picks each field by name, so nothing else of the device row, the policy or a recent entry (a
 * credential, a hash, a token, a role) can reach the answer.
 */
export function toFloorDeviceAnswer(
  device: Pick<FloorDevice, 'locationLabel' | 'branchId'>,
  policy: PolicyValues,
  recent: readonly RecentPerson[],
): FloorDeviceAnswer {
  return {
    locationLabel: device.locationLabel,
    branchId: device.branchId,
    pinLength: policy.pin.length,
    codePinAllowed: policy.floor.codePinAllowed,
    idleMinutes: policy.idleMinutes,
    absoluteHours: policy.absoluteHours,
    warnSeconds: policy.warnSeconds,
    recent: recent.map((person) => ({
      userId: person.userId,
      displayName: person.displayName,
      initials: person.initials,
    })),
  };
}

/** The mobile level's policy and, when the customer shows it, the device's recent people. */
async function readFloorDeviceAnswer(
  db: IamDatabase,
  device: FloorDevice,
): Promise<FloorDeviceAnswer> {
  const { values } = await resolvePolicy(db, device.organizationId, 'mobile');
  const recent = values.floor.recentShown
    ? await listRecent(db, {
        organizationId: device.organizationId,
        deviceId: device.id,
        limit: values.floor.recentCount,
      })
    : [];
  return toFloorDeviceAnswer(device, values, recent);
}

/** With no client address (the server always sets the peer), every such read shares one bucket. */
const NO_ADDRESS_KEY = 'unknown:floor-device';

/**
 * The limiter's key: the client address as the sign-in throttle keys it. With no address, one
 * fixed key: a key taken from the credential would be free to change, so the limit would never
 * apply. The shared bucket only limits the rate; nothing is recorded.
 */
function limitKey(address: string | null): string {
  return address === null ? NO_ADDRESS_KEY : throttleAddress(address);
}

function refuse(): never {
  throw APIError.from('UNAUTHORIZED', INVALID_FLOOR_DEVICE);
}

/**
 * `POST /api/auth/floor/device`: an enrolled floor device reads its place label, the floor policy
 * of the mobile level and, when `floor.recentShown` is on, its recent people (ADR-0023 decisions 8
 * and 9). The credential travels in the body, never the URL. The per-address limit runs before any
 * database work, and an unknown device, a revoked one and a bad body get one generic 401. The
 * answer is never stored by a cache. It writes nothing, and never answers a PIN, a badge, a
 * credential, or anything of another device or organisation.
 */
export function floorDeviceRead(db: IamDatabase, options: { trustedProxyHops: number }) {
  // One limiter for the plugin's life: a limiter made per request would count nothing.
  const allow = createRequestLimiter();
  return createAuthEndpoint(
    '/floor/device',
    {
      method: 'POST',
      // Parsed in the handler, so a bad body is the same 401 as an unknown device.
      body: z.record(z.string(), z.unknown()),
    },
    async (ctx) => {
      ctx.setHeader('Cache-Control', 'no-store');
      const parsed = floorDeviceReadBody.safeParse(ctx.body);
      if (!parsed.success) {
        return refuse();
      }
      const headers = ctx.request?.headers ?? ctx.headers;
      const address = clientAddress({
        forwardedFor: headers?.get('x-forwarded-for'),
        peer: headers?.get(PEER_HEADER),
        hops: options.trustedProxyHops,
      });
      if (!allow(limitKey(address))) {
        throw new APIError('TOO_MANY_REQUESTS', RATE_LIMITED, {
          'Cache-Control': 'no-store',
          'Retry-After': RETRY_AFTER_SECONDS,
        });
      }
      const device = await findDeviceByCredential(db, parsed.data.deviceCredential);
      if (!device) {
        return refuse();
      }
      return ctx.json(await readFloorDeviceAnswer(db, device));
    },
  );
}
