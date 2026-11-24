/**
 * SSRF guard for tenant configurable endpoint URLs (Azure OpenAI, self hosted models).
 *
 * The URL is checked before any request is made:
 *   1. The scheme must be https. Plain http is allowed only with `allowHttp`, for local development.
 *   2. User info in the URL is refused.
 *   3. Loopback, private, link local, carrier grade NAT and metadata addresses are refused,
 *      as are local host names. The URL parser has already normalised decimal, octal and
 *      hex IPv4 spellings to dotted form.
 *   4. When `allowedHosts` is given, the host must match an entry (exact or `*.suffix`).
 *
 * `assertSafeEndpointUrlResolved` also resolves the host name and checks every address,
 * which catches a public name that points at a private address. A rebinding race between
 * check and connect still needs egress controls at the network layer.
 */

import { SsrfBlockedError } from './types';

export interface SsrfOptions {
  allowHttp?: boolean;
  allowedHosts?: string[];
}

export type HostLookup = (hostname: string) => Promise<string[]>;

const BLOCKED_NAMES = new Set(['localhost', 'ip6-localhost', 'ip6-loopback', 'broadcasthost', 'metadata.google.internal']);
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.home.arpa'];

function ipv4Parts(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = [m[1], m[2], m[3], m[4]].map((p) => Number(p));
  return parts.every((p) => p <= 255) ? parts : null;
}

function isBlockedIpv4(p: number[]): boolean {
  const [a, b] = p as [number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isBlockedIpv6(host: string): boolean {
  const h = host.replace(/^\[/, '').replace(/\]$/, '').toLowerCase();
  if (h === '::' || h === '::1') return true;
  if (h.startsWith('::ffff:') || h.startsWith('64:ff9b:')) return true;
  return /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('ff');
}

/** True when an address literal (IPv4 or IPv6) must not be contacted. */
export function isBlockedAddress(address: string): boolean {
  const v4 = ipv4Parts(address);
  if (v4) return isBlockedIpv4(v4);
  return address.includes(':') && isBlockedIpv6(address);
}

function hostAllowed(host: string, allowed: string[]): boolean {
  return allowed.some((entry) => {
    const e = entry.toLowerCase();
    return e.startsWith('*.') ? host.endsWith(e.slice(1)) : host === e;
  });
}

/** Throws `SsrfBlockedError` when the URL is not safe to call. Returns the parsed URL. */
export function assertSafeEndpointUrl(rawUrl: string, options: SsrfOptions = {}): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError('not a valid URL');
  }
  if (url.protocol !== 'https:' && !(options.allowHttp && url.protocol === 'http:')) {
    throw new SsrfBlockedError('scheme must be https');
  }
  if (url.username || url.password) throw new SsrfBlockedError('credentials in URL');

  const host = url.hostname.toLowerCase();
  if (BLOCKED_NAMES.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new SsrfBlockedError('local host name');
  }
  if (isBlockedAddress(host)) throw new SsrfBlockedError('private or reserved address');
  if (options.allowedHosts && !hostAllowed(host, options.allowedHosts)) {
    throw new SsrfBlockedError('host is not on the allow list');
  }
  return url;
}

/** Like `assertSafeEndpointUrl`, and also checks every address the host name resolves to. */
export async function assertSafeEndpointUrlResolved(
  rawUrl: string,
  lookup: HostLookup,
  options: SsrfOptions = {},
): Promise<URL> {
  const url = assertSafeEndpointUrl(rawUrl, options);
  const host = url.hostname.replace(/^\[/, '').replace(/\]$/, '');
  if (ipv4Parts(host) || host.includes(':')) return url;
  const addresses = await lookup(host);
  if (addresses.length === 0 || addresses.some(isBlockedAddress)) {
    throw new SsrfBlockedError('host resolves to a private or reserved address');
  }
  return url;
}
