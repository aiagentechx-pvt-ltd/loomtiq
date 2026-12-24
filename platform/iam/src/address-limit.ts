import { clientAddress, PEER_HEADER } from './client-address.js';
import { createRequestLimiter } from './public-sign-in.js';

export const RATE_LIMITED = {
  code: 'RATE_LIMITED',
  message: 'Too many requests. Try again later.',
} as const;

/** The server always sets the peer, so this is one shared count for requests that cannot happen over HTTP. */
export const NO_ADDRESS_KEY = 'unknown';

/** `Retry-After` is the whole window: the longest wait, not the time left. */
export function tooManyHeaders(windowSeconds: number) {
  return { 'Cache-Control': 'no-store', 'Retry-After': String(windowSeconds) };
}

/**
 * The limit of one path for each client address, for a plugin's `onRequest`: before the body or the
 * database is read. Each limit has its own counts, so make it once, not for each request.
 */
export function createAddressLimit(options: {
  path: string;
  limit: number;
  windowSeconds: number;
  trustedProxyHops: number;
}): (request: Request) => { response: Response } | undefined {
  const { path, limit, windowSeconds, trustedProxyHops } = options;
  const allow = createRequestLimiter({ limit, windowMs: windowSeconds * 1000 });
  return (request) => {
    if (!new URL(request.url).pathname.endsWith(path)) {
      return undefined;
    }
    const address = clientAddress({
      forwardedFor: request.headers.get('x-forwarded-for'),
      peer: request.headers.get(PEER_HEADER),
      hops: trustedProxyHops,
    });
    if (allow(address ?? NO_ADDRESS_KEY)) {
      return undefined;
    }
    return {
      response: Response.json(RATE_LIMITED, {
        status: 429,
        headers: tooManyHeaders(windowSeconds),
      }),
    };
  };
}
