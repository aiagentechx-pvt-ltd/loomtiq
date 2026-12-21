import { isInNetworks, parseIpv4, parseNetworks, type Ipv4Network } from './cidr';

/** The raw printing port of a network label printer. It is fixed, so it is never a setting. */
export const PRINTER_PORT = 9100;

/**
 * This network, loopback, link-local (it holds the cloud metadata address), and everything from
 * 224.0.0.0 up (multicast, reserved and broadcast). No printer has such an address, so an
 * allow-list cannot open them.
 */
const ALWAYS_REFUSED = parseNetworks('0.0.0.0/8,127.0.0.0/8,169.254.0.0/16,224.0.0.0/3');

export type PrintRefusalCode =
  'printer_address_not_allowed' | 'printing_not_configured' | 'print_job_too_large';

/** The job was refused before any connection was opened, so nothing was printed. */
export class PrintRefusedError extends Error {
  constructor(
    readonly code: PrintRefusalCode,
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'PrintRefusedError';
  }
}

const HOST_SHOWN_LENGTH = 64;

/** Quoted and cut, so what a person typed cannot add a line to a log or fill it. */
const quotedHost = (host: string): string => JSON.stringify(host.slice(0, HOST_SHOWN_LENGTH));

export interface PrinterAddress {
  host: string;
  /** Only 9100 is accepted. Leave it out unless the address came with a port. */
  port?: number;
}

/**
 * Throws `PrintRefusedError` unless the server may open a connection to this printer. Use it when
 * a printer is registered; the guarded sender applies it again on every send.
 */
export function assertPrinterAddress(
  { host, port = PRINTER_PORT }: PrinterAddress,
  allowedNetworks: readonly Ipv4Network[],
): void {
  if (allowedNetworks.length === 0) {
    throw new PrintRefusedError('printing_not_configured', 'no printer network is allowed');
  }
  if (port !== PRINTER_PORT) {
    throw new PrintRefusedError(
      'printer_address_not_allowed',
      `port ${port} is not the printer port ${PRINTER_PORT}`,
    );
  }
  const address = parseIpv4(host);
  if (address === undefined) {
    throw new PrintRefusedError(
      'printer_address_not_allowed',
      `${quotedHost(host)} is not an IPv4 address such as 192.168.10.5`,
    );
  }
  if (isInNetworks(address, ALWAYS_REFUSED)) {
    throw new PrintRefusedError(
      'printer_address_not_allowed',
      `${host} is a loopback, link-local or reserved address`,
    );
  }
  if (!isInNetworks(address, allowedNetworks)) {
    throw new PrintRefusedError(
      'printer_address_not_allowed',
      `${host} is outside the allowed printer networks`,
    );
  }
}
