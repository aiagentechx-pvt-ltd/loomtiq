export type Channel = 'email' | 'sms' | 'whatsapp' | 'push';

export const CHANNELS: readonly Channel[] = ['email', 'sms', 'whatsapp', 'push'];

/**
 * How a failed provider call should be handled.
 * - `transient` and `rate_limited` are retried.
 * - `permanent` and `invalid_recipient` are not retried; the router moves to the next channel.
 */
export type ErrorClass = 'transient' | 'rate_limited' | 'permanent' | 'invalid_recipient';

export const RETRYABLE: ReadonlySet<ErrorClass> = new Set<ErrorClass>(['transient', 'rate_limited']);

/** Providers throw this so the sender knows how to react. Any other thrown error counts as `transient`. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly errorClass: ErrorClass,
    /** Delay the provider asked for, in milliseconds, for example from a Retry-After header. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/** What a provider receives. Rendering and address checks are already done. */
export interface ProviderRequest {
  tenantId: string;
  channel: Channel;
  /** Email address, E.164 phone number or push token, depending on the channel. */
  to: string;
  subject?: string;
  body: string;
  format: 'text' | 'html';
  language: string;
  templateKey: string;
  /** Id of the template as registered with the provider or regulator, when the template carries one. */
  providerTemplateId?: string;
  /** Values for providers that take positional template parameters, in the template's declared order. */
  templateParameters?: string[];
  /** Regulatory metadata copied from the template, for example a registered sender or template id. */
  regulatory: Record<string, string>;
  /** Stable per channel and message. Providers that support de-duplication should pass it on. */
  idempotencyKey: string;
  data?: Record<string, string>;
}

export interface ProviderResult {
  providerMessageId?: string;
}

/** One provider per channel. A host implements this for its email, SMS, WhatsApp or push vendor. */
export interface ChannelProvider {
  send(request: ProviderRequest): Promise<ProviderResult>;
}

export type Providers = Partial<Record<Channel, ChannelProvider>>;

export interface Template {
  tenantId: string;
  key: string;
  /** BCP 47 tag, for example `en` or `pt-BR`. */
  language: string;
  channel: Channel;
  subject?: string;
  /** Text with `{{name}}` placeholders. */
  body: string;
  /** `html` escapes substituted values. Defaults to `text`. */
  format?: 'text' | 'html';
  providerTemplateId?: string;
  /** Names of variables, in the order a provider expects them as positional parameters. */
  parameterOrder?: string[];
  /** Free-form regulatory data a country may require, kept as plain strings. */
  regulatory?: Record<string, string>;
}

/** Template lookup port. Always scoped by tenant. */
export interface TemplateRepository {
  find(tenantId: string, key: string, language: string, channel: Channel): Promise<Template | null>;
}

export type ConsentStatus = 'opted_in' | 'opted_out';

export interface ConsentRecord {
  tenantId: string;
  recipientId: string;
  channel: Channel;
  status: ConsentStatus;
  recordedAt: Date;
}

/** Opt-in and opt-out port. One row per tenant, recipient and channel. */
export interface ConsentStore {
  get(tenantId: string, recipientId: string, channel: Channel): Promise<ConsentStatus | null>;
  set(record: ConsentRecord): Promise<void>;
}

export type SendStatus = 'sent' | 'suppressed' | 'failed' | 'in_progress';

export interface ChannelAttempt {
  channel: Channel;
  status: 'sent' | 'skipped' | 'failed';
  /** Why a channel was skipped or failed. Never contains addresses or message text. */
  reason?: string;
  errorClass?: ErrorClass;
  /** Number of provider calls made on this channel. */
  calls?: number;
  providerMessageId?: string;
}

/** Plain JSON, so an idempotency store can keep it as is. */
export interface SendOutcome {
  status: SendStatus;
  channel?: Channel;
  providerMessageId?: string;
  attempts: ChannelAttempt[];
  /** True when the caller may call `send` again with the same key and expect a new try. */
  retryable: boolean;
  retryAfterMs?: number;
}

export type BeginResult =
  | { state: 'started' }
  | { state: 'in_progress'; retryAfterMs: number }
  | { state: 'completed'; outcome: SendOutcome };

/**
 * Idempotency port. `begin` must be atomic: of two concurrent calls with the same
 * tenant and key, only one gets `started`. A claim older than its lease can be taken again.
 */
export interface IdempotencyStore {
  begin(tenantId: string, key: string, now: Date, leaseMs: number): Promise<BeginResult>;
  complete(tenantId: string, key: string, outcome: SendOutcome): Promise<void>;
  /** Frees the key so a later call can try again. */
  release(tenantId: string, key: string): Promise<void>;
}

export interface Recipient {
  /** Stable id of the person, used for consent lookups. */
  id: string;
  email?: string;
  /** International format, for example `+14155550123`. */
  phone?: string;
  pushTokens?: string[];
  /** Preferred language tag. */
  language?: string;
}
