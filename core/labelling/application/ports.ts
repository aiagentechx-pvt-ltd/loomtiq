import type { Ipv4Network, PrinterJob, SendOutcome } from '@loomtiq/print';

/**
 * The deployment's printer networks (ADR-0033 D3), read by the host from its environment. Never
 * tenant data and never a body field. An empty list means printing is off.
 */
export type AllowedNetworks = () => readonly Ipv4Network[];

/** Sends one ZPL job to a printer. The host wires the guarded sender of `@loomtiq/print`. */
export interface PrinterSender {
  send(job: PrinterJob): Promise<SendOutcome>;
}

/** The host wires each port. */
export interface LabellingPorts {
  readonly allowedNetworks: AllowedNetworks;
}
