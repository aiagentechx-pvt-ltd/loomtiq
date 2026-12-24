import { isIP } from 'node:net';

/** The header the HTTP server sets from the socket, replacing anything the client sent under that name. */
export const PEER_HEADER = 'x-iam-peer';

/**
 * The header in which the HTTP server hands Better Auth the client's address, replacing anything the
 * client sent under that name. The library's own reading of `X-Forwarded-For` fails when the header
 * holds more than one address, and then counts every caller together.
 */
export const CLIENT_ADDRESS_HEADER = 'x-iam-client-address';

/** The eight 16-bit groups of an IPv6 address, or null when it is not one. */
function groupsOf(address: string): number[] | null {
  let text = address;
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted?.[1]) {
    const parts = dotted[1].split('.').map(Number);
    const [a = 0, b = 0, c = 0, d = 0] = parts;
    text =
      text.slice(0, -dotted[1].length) +
      ((a << 8) | b).toString(16) +
      ':' +
      ((c << 8) | d).toString(16);
  }
  const [head = '', tail, ...rest] = text.split('::');
  if (rest.length > 0) {
    return null;
  }
  const left = head === '' ? [] : head.split(':');
  const right = tail === undefined || tail === '' ? [] : tail.split(':');
  const missing = 8 - left.length - right.length;
  if (tail === undefined ? missing !== 0 : missing < 1) {
    return null;
  }
  const groups = [
    ...left,
    ...Array.from({ length: tail === undefined ? 0 : missing }, () => '0'),
    ...right,
  ].map((group) => Number.parseInt(group, 16));
  return groups.length === 8 && groups.every((group) => Number.isInteger(group)) ? groups : null;
}

/**
 * An address as the throttle keys it. An IPv4 address is itself. An IPv6 address is its /64: one
 * subscriber is handed a whole /64, so keying on the full address would let one machine rotate
 * through billions of them. Null when the text is not an address.
 */
function clean(address: string | null | undefined): string | null {
  if (!address) {
    return null;
  }
  const trimmed = address.trim().replace(/^::ffff:/i, '');
  const version = isIP(trimmed);
  if (version === 4) {
    return trimmed;
  }
  const groups = version === 6 ? groupsOf(trimmed.toLowerCase()) : null;
  return groups
    ? `${groups
        .slice(0, 4)
        .map((group) => group.toString(16))
        .join(':')}::/64`
    : null;
}

/**
 * The address a request came from. With no trusted proxy (`hops` 0) it is the socket's peer: the
 * client controls `X-Forwarded-For`, so it is not read. With `hops` trusted proxies in front, each
 * adds the address it saw to the right of the header, so the client's address is `hops` entries
 * from the right. A header with fewer entries than that, or an entry that is not an address, falls
 * back to the socket's peer. An IPv6 address is keyed by its /64. Null when no address can be told.
 */
export function clientAddress(input: {
  forwardedFor: string | null | undefined;
  peer: string | null | undefined;
  hops: number;
}): string | null {
  const peer = clean(input.peer);
  if (input.hops <= 0 || !input.forwardedFor) {
    return peer;
  }
  const entries = input.forwardedFor.split(',').map((entry) => entry.trim());
  const index = entries.length - input.hops;
  return (index >= 0 ? clean(entries[index]) : null) ?? peer;
}

/**
 * The key the throttle uses for an address the product passed in (unlock, change of password): the
 * same one `clientAddress` gives a sign-in, so an IPv6 client is its /64 on every path. A value that
 * is not an address (the product's `unknown:<tenant>` bucket) is kept as it is.
 */
export function throttleAddress(address: string): string {
  return clean(address) ?? address;
}

/**
 * `clientAddress` as `CLIENT_ADDRESS_HEADER` carries it: an IPv6 /64 is written as its first
 * address, because the library takes no prefix (it counts by /64 itself). Empty when there is none.
 */
export function libraryClientAddress(input: Parameters<typeof clientAddress>[0]): string {
  return clientAddress(input)?.replace(/\/64$/, '') ?? '';
}
