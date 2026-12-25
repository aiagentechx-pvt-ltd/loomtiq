import type { BetterAuthPlugin } from 'better-auth';
import { createAddressLimit } from './address-limit.js';
import { withoutLibraryLimit } from './library-limit.js';
import { REVOKE_PATH, TOKEN_PATH } from './refresh-grace.js';

const WINDOW_SECONDS = 60;

/**
 * Requests in a minute from one address. All handhelds of a site can share one, and so do all web
 * users at the token endpoint, which the web API calls for them. The codes and tokens sent here are
 * long random values: these limits hold off a flood, they do not guard a secret against guessing.
 */
const LIMITS = [
  { path: TOKEN_PATH, limit: 200 },
  // The sign-in page comes next and allows as many loads: change `PAGE_LOADS_PER_WINDOW` with it.
  { path: '/oauth2/authorize', limit: 200 },
  { path: REVOKE_PATH, limit: 200 },
  // The field app reads it before each of the requests above.
  { path: '/.well-known/openid-configuration', limit: 600 },
];

/**
 * How many requests a site may send to the OAuth provider (#1220), in place of the library's limits.
 * It must stand before `oauthProvider`: the library takes the first plugin with a rule for a path.
 */
export function providerRequestLimit(options: { trustedProxyHops: number }): BetterAuthPlugin {
  const addressLimits = LIMITS.map(({ path, limit }) =>
    createAddressLimit({ path, limit, windowSeconds: WINDOW_SECONDS, ...options }),
  );
  return {
    id: 'provider-request-limit',
    onRequest: async (request) => {
      for (const refuseFlood of addressLimits) {
        const refusal = refuseFlood(request);
        if (refusal) {
          return refusal;
        }
      }
      return undefined;
    },
    rateLimit: LIMITS.map(({ path }) => withoutLibraryLimit(path)),
  };
}
