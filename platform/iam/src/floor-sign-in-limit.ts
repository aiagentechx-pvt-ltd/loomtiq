import { APIError } from 'better-auth/api';
import {
  createAddressLimit,
  NO_ADDRESS_KEY,
  RATE_LIMITED,
  tooManyHeaders,
} from './address-limit.js';
import type { IamDatabase } from './db.js';
import type { FloorDevice } from './floor-device.js';
import { resolvePolicy } from './policy.js';
import { POLICY_FIELDS } from './policy-values.js';
import { createRequestCounter, createRequestLimiter } from './public-sign-in.js';

export const FLOOR_SIGN_IN_PATH = '/sign-in/floor';
export const FLOOR_SET_PIN_PATH = '/sign-in/floor/set-pin';

/** The policy screen says "every 10 seconds" (`access.policy.unit.everyTenSeconds`): change both together. */
const WINDOW_SECONDS = 10;
const WINDOW_MS = WINDOW_SECONDS * 1000;
/** One person signs in at a time on a device; the library allows as many on its own sign-in routes. */
const SIGN_INS_PER_DEVICE = 3;
/** No customer's policy allows more from one address. */
const HIGHEST_PER_ADDRESS = POLICY_FIELDS['floor.signInsPerAddress'].max;

/** Who asks to sign in at the floor: the device, when it is known, and the client's address. */
export interface FloorCaller {
  device: FloorDevice | null;
  address: string | null;
}

/**
 * How many floor sign-ins (#647) or first PINs (#1220) may start in 10 seconds. Make one for each
 * path: each has its own counts. All handhelds of a site can share one address, so the narrow limit
 * is for each enrolled device and the address has a wide one, which the customer's policy sets. It
 * takes the place of the library's limit, which knows only the address.
 */
export function createFloorSignInLimit(
  db: IamDatabase,
  options: { path: string; trustedProxyHops: number },
) {
  const allowDevice = createRequestLimiter({ limit: SIGN_INS_PER_DEVICE, windowMs: WINDOW_MS });
  // Apart from the devices, so a flood of made-up addresses pushes no device out of its count.
  const allowUnknownDevice = createRequestLimiter({
    limit: SIGN_INS_PER_DEVICE,
    windowMs: WINDOW_MS,
  });
  const countAtCustomer = createRequestCounter({ windowMs: WINDOW_MS });

  return {
    /**
     * For the plugin's `onRequest`: before the body or the database is read, and before the
     * provider judges the `oauth_query`, whose refusals never reach the handler.
     */
    refuseFlood: createAddressLimit({
      ...options,
      limit: HIGHEST_PER_ADDRESS,
      windowSeconds: WINDOW_SECONDS,
    }),

    /**
     * Throws the 429 when the device or the address has started too many. The device comes first:
     * one that repeats itself uses up nothing of its site's count. An unknown and a revoked device
     * are counted alike, for their address.
     */
    async check({ device, address }: FloorCaller): Promise<void> {
      const addressKey = address ?? NO_ADDRESS_KEY;
      if (!device || device.revokedAt !== null) {
        if (!allowUnknownDevice(addressKey)) {
          refuseTooMany();
        }
        return;
      }
      if (!allowDevice(device.id)) {
        refuseTooMany();
      }
      const { floor } = (await resolvePolicy(db, device.organizationId, 'mobile')).values;
      // Per customer, so one customer's handhelds never use up the count of another behind the same address.
      const started = countAtCustomer(`${device.organizationId} ${addressKey}`);
      if (started > floor.signInsPerAddress) {
        refuseTooMany();
      }
    },
  };
}

export type FloorSignInLimit = ReturnType<typeof createFloorSignInLimit>;

function refuseTooMany(): never {
  throw new APIError('TOO_MANY_REQUESTS', RATE_LIMITED, tooManyHeaders(WINDOW_SECONDS));
}
