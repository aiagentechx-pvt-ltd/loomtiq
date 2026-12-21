import {
  assertPrinterAddress,
  PRINTER_PORT,
  PrintRefusedError,
  type PrinterAddress,
} from './address-guard';
import type { Ipv4Network } from './cidr';
import { writeBytes, type SendOutcome } from './write-bytes';

const MAX_JOB_BYTES = 64 * 1024;

export interface GuardedSenderOptions {
  allowedNetworks: readonly Ipv4Network[];
}

export interface PrinterJob extends PrinterAddress {
  zpl: string;
}

export interface GuardedSender {
  /** Rejects with `PrintRefusedError` before connecting; otherwise says how the send ended. */
  send(job: PrinterJob): Promise<SendOutcome>;
}

/**
 * The only way to send ZPL to a printer. Every send checks the address against the deployment's
 * networks and always goes to port 9100. It never retries and never returns what a printer replies.
 */
export function createGuardedSender({ allowedNetworks }: GuardedSenderOptions): GuardedSender {
  return {
    async send({ host, port, zpl }) {
      assertPrinterAddress({ host, port }, allowedNetworks);
      const bytes = Buffer.from(zpl, 'utf8');
      if (bytes.byteLength > MAX_JOB_BYTES) {
        throw new PrintRefusedError(
          'print_job_too_large',
          `the job is ${bytes.byteLength} bytes and the limit is ${MAX_JOB_BYTES}`,
        );
      }
      return writeBytes({ host, port: PRINTER_PORT }, bytes);
    },
  };
}
