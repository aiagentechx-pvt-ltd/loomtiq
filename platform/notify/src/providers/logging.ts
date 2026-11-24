import type { Channel, ChannelProvider, ProviderRequest, ProviderResult } from '../ports';

export type LogFn = (message: string, fields: Record<string, unknown>) => void;

/** Hides most of an address so logs do not carry contact details. */
export function maskAddress(address: string): string {
  if (address.length <= 4) return '****';
  return `${address.slice(0, 2)}***${address.slice(-2)}`;
}

/**
 * Provider that sends nothing and logs what it would have sent, without the message
 * text. Use it for local development or for a channel a host has not wired up yet.
 */
export class LoggingProvider implements ChannelProvider {
  private counter = 0;

  constructor(
    readonly channel: Channel,
    private readonly log: LogFn,
  ) {}

  async send(request: ProviderRequest): Promise<ProviderResult> {
    const providerMessageId = `logged-${this.channel}-${++this.counter}`;
    this.log('notification not sent: logging provider', {
      channel: request.channel,
      to: maskAddress(request.to),
      templateKey: request.templateKey,
      language: request.language,
      idempotencyKey: request.idempotencyKey,
    });
    return { providerMessageId };
  }
}
