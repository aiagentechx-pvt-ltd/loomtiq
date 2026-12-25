import type { IncomingMessage, ServerResponse } from 'node:http';
import { eq } from 'drizzle-orm';
import { clientAddress, throttleAddress } from './client-address.js';
import type { IamDatabase } from './db.js';
import { findOrganizationIdByHost } from './host.js';
import { currentNotices } from './notice.js';
import { organization } from './schema.js';

/** The application whose notices the sign-in page shows. */
export const WEB_APPLICATION = 'web';

/** Matches no organisation, so an unknown host does the same reads as a known one. */
const NO_ORGANISATION = '00000000-0000-0000-0000-000000000000';

/**
 * How often one address may load the sign-in page in one window: as often as it may ask
 * `/oauth2/authorize` before it, so that the page is not the step that refuses a busy office.
 */
export const PAGE_LOADS_PER_WINDOW = 200;
/** The default limit of `createRequestLimiter`, which the public endpoint and the floor device read use. */
const REQUESTS_PER_WINDOW = 60;
/**
 * The window of the page's limit and the public endpoint's, and what `Retry-After` says past it: the
 * longest wait, not the time left.
 * Also the default window of `createRequestLimiter`: the floor device read and the floor activity
 * report use it and send a `RETRY_AFTER_SECONDS` of their own, so change those with it.
 */
export const CLIENT_LIMIT_WINDOW_SECONDS = 60;
const WINDOW_MS = CLIENT_LIMIT_WINDOW_SECONDS * 1000;
const MAX_ADDRESSES = 10_000;

/** Whether a key, such as a client address, is still within its limit; it counts as `createRequestCounter` does. */
export function createRequestLimiter(
  options: { limit?: number; windowMs?: number; maxKeys?: number } = {},
): (key: string, now?: number) => boolean {
  const limit = options.limit ?? REQUESTS_PER_WINDOW;
  const countRequest = createRequestCounter(options);
  return (key, now) => countRequest(key, now) <= limit;
}

/**
 * Counts the requests of a key in a fixed window, this one included. It lives in this process, so
 * with several IAM instances each keeps its own count. The map never holds more than
 * `MAX_ADDRESSES` keys: when it is full, expired windows go first and then the oldest.
 */
export function createRequestCounter(
  options: { windowMs?: number; maxKeys?: number } = {},
): (key: string, now?: number) => number {
  const windowMs = options.windowMs ?? WINDOW_MS;
  const maxKeys = options.maxKeys ?? MAX_ADDRESSES;
  const windows = new Map<string, { start: number; count: number }>();
  return (key, now = Date.now()) => {
    const current = windows.get(key);
    if (current && now - current.start < windowMs) {
      current.count += 1;
      return current.count;
    }
    windows.delete(key);
    if (windows.size >= maxKeys) {
      for (const [other, entry] of windows) {
        if (now - entry.start >= windowMs) {
          windows.delete(other);
        }
      }
      while (windows.size >= maxKeys) {
        const oldest = windows.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        windows.delete(oldest);
      }
    }
    windows.set(key, { start: now, count: 1 });
    return 1;
  };
}

/**
 * Whether a request's client address is still within its limit, keyed the way the sign-in throttle
 * keys it. Ask before any database work. Each limit has its own counts, so make it
 * once, not for each request. For the server's own routes; a Better Auth plugin uses
 * `createAddressLimit`.
 */
export function createClientLimit(
  trustedProxyHops: number,
  limit = REQUESTS_PER_WINDOW,
): (req: IncomingMessage) => boolean {
  const allow = createRequestLimiter({ limit });
  return (req) => {
    const address = clientAddress({
      forwardedFor: header(req.headers['x-forwarded-for']),
      peer: req.socket.remoteAddress,
      hops: trustedProxyHops,
    });
    return allow(address === null ? 'unknown' : throttleAddress(address));
  };
}

export type SignInInfo = {
  customerName: string;
  notices: { when: string; what: string }[];
  footer: {
    company: string | null;
    supportContact: string | null;
    businessDate: string | null;
    environment: string | null;
  };
};

/**
 * What anyone may read about a customer before signing in. Only public fields: the customer's
 * name, the notices for the web application, and footer values. `company` and `supportContact`
 * are `null` because IAM holds neither today. `businessDate` is `null` because it belongs to a
 * branch. There is no version and no production label.
 */
export async function readSignInInfo(
  db: IamDatabase,
  organizationId: string | null,
  environment: string | null,
  now: Date = new Date(),
): Promise<SignInInfo | null> {
  const id = organizationId ?? NO_ORGANISATION;
  const [owner] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, id))
    .limit(1);
  const notices = await currentNotices(db, id, WEB_APPLICATION, now);
  if (organizationId === null || !owner) {
    return null;
  }
  return {
    customerName: owner.name,
    notices: notices.map((item) => ({
      when: `${item.validFrom.toISOString()}${item.validTo ? `/${item.validTo.toISOString()}` : ''}`,
      what: item.text,
    })),
    footer: { company: null, supportContact: null, businessDate: null, environment },
  };
}

/**
 * `GET /api/public/sign-in-info`. The customer is the one that owns the `Host` header, found the
 * way sign-in finds it. `X-Forwarded-Host` is never read: whatever a proxy does with it, the answer
 * holds one customer's data for the host the request names, and the response says `Vary: Host`
 * so a shared cache keys on it. Every answer, errors included, carries `Vary: Host`; only a
 * found customer's is cacheable.
 */
export function createSignInInfoHandler(options: {
  db: IamDatabase;
  trustedProxyHops: number;
  environment: string | null;
}): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const isWithinLimit = createClientLimit(options.trustedProxyHops);
  const send = (res: ServerResponse, status: number, body: unknown, cache: string): void => {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      vary: 'Host',
      'cache-control': cache,
      ...(status === 429 ? { 'retry-after': String(CLIENT_LIMIT_WINDOW_SECONDS) } : {}),
    });
    res.end(JSON.stringify(body));
  };
  return async (req, res) => {
    if (!isWithinLimit(req)) {
      send(res, 429, { error: 'rate_limited' }, 'no-store');
      return;
    }
    try {
      const organizationId = await findOrganizationIdByHost(options.db, header(req.headers.host));
      const info = await readSignInInfo(options.db, organizationId, options.environment);
      if (info === null) {
        send(res, 404, { error: 'not_found' }, 'no-store');
        return;
      }
      send(res, 200, info, 'public, max-age=60');
    } catch {
      send(res, 500, { error: 'server_error' }, 'no-store');
    }
  };
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
