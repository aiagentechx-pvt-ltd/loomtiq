/** A range of IPv4 addresses, both ends included. The addresses are 32-bit whole numbers. */
export interface Ipv4Network {
  firstAddress: number;
  lastAddress: number;
}

export class InvalidNetworkError extends Error {
  constructor(entry: string, reason: string) {
    super(`"${entry}" is not a valid network: ${reason}`);
    this.name = 'InvalidNetworkError';
  }
}

const OCTET = '(0|[1-9]\\d{0,2})';
const DOTTED_QUAD = new RegExp(`^${OCTET}\\.${OCTET}\\.${OCTET}\\.${OCTET}$`);
const PREFIX_LENGTH = /^(?:0|[1-9]\d?)$/;
const MAX_OCTET = 255;
const OCTET_VALUES = 256;
const ADDRESS_BITS = 32;

/**
 * The address as a 32-bit whole number, or undefined when it is not written as four plain decimal
 * parts. Other spellings are refused because the operating system may read them as another address.
 */
export function parseIpv4(address: string): number | undefined {
  const octets = DOTTED_QUAD.exec(address)?.slice(1).map(Number);
  if (!octets || octets.some((octet) => octet > MAX_OCTET)) return undefined;
  // Not a bit shift: those are signed in JavaScript, so 128.0.0.0 and up would be negative.
  return octets.reduce((address32, octet) => address32 * OCTET_VALUES + octet, 0);
}

function parseNetwork(entry: string): Ipv4Network {
  const [base = '', prefixText = '', ...rest] = entry.split('/');
  const firstAddress = parseIpv4(base);
  const isPrefixValid = PREFIX_LENGTH.test(prefixText) && Number(prefixText) <= ADDRESS_BITS;
  if (firstAddress === undefined || !isPrefixValid || rest.length > 0) {
    throw new InvalidNetworkError(entry, 'write it as an IPv4 range such as 192.168.10.0/24');
  }
  const addressCount = 2 ** (ADDRESS_BITS - Number(prefixText));
  if (firstAddress % addressCount !== 0) {
    throw new InvalidNetworkError(entry, `the address is not the first one of a /${prefixText}`);
  }
  return { firstAddress, lastAddress: firstAddress + addressCount - 1 };
}

/**
 * Read a comma-separated list of IPv4 ranges, such as the deployment's printer networks. A blank
 * setting gives an empty list. Any entry that is not a valid range throws and is named.
 */
export function parseNetworks(setting: string): Ipv4Network[] {
  if (setting.trim() === '') return [];
  return setting.split(',').map((entry) => parseNetwork(entry.trim()));
}

export function isInNetworks(address: number, networks: readonly Ipv4Network[]): boolean {
  return networks.some(
    ({ firstAddress, lastAddress }) => address >= firstAddress && address <= lastAddress,
  );
}
