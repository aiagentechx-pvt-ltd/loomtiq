import { normalizeE164 } from './phone';
import {
  ProviderError,
  RETRYABLE,
  type Channel,
  type ChannelAttempt,
  type ConsentStore,
  type ErrorClass,
  type IdempotencyStore,
  type ProviderRequest,
  type Providers,
  type Recipient,
  type SendOutcome,
  type Template,
  type TemplateRepository,
} from './ports';
import { computeBackoff, DEFAULT_RETRY_POLICY, type RetryPolicy } from './retry';
import { languageCandidates, MissingVariableError, renderTemplate, type TemplateVariables } from './template';

/** Which channels a type of message may use, in fallback order. */
export interface RouteRule {
  /** First channel that delivers wins; the rest are fallbacks. */
  channels: readonly Channel[];
  /** When true, a recipient with no recorded opt-in is skipped (typical for marketing). Default false. */
  requireOptIn?: boolean;
  /** When true, an explicit opt-out is ignored. Only for messages a host is legally obliged to send. Default false. */
  overrideOptOut?: boolean;
}

export interface NotifyDeps {
  providers: Providers;
  templates: TemplateRepository;
  consent: ConsentStore;
  idempotency: IdempotencyStore;
  /** Routing by message type, for example `invoice_issued` or `otp`. */
  routes: Record<string, RouteRule>;
  retry?: Partial<RetryPolicy>;
  /** Language tags tried after the recipient's own. Defaults to `['en']`. */
  languageFallbacks?: readonly string[];
  /**
   * Waits between retries. Retries inside one call happen only when this is supplied;
   * without it each channel gets one try and the outcome tells the caller when to try again.
   */
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  random?: () => number;
  /** How long a claimed key blocks other calls if the claimer crashes. Default 5 minutes. */
  leaseMs?: number;
}

export interface SendRequest {
  tenantId: string;
  /** Same key, same message: a repeated call never sends twice. Derive it from the business event. */
  idempotencyKey: string;
  messageType: string;
  recipient: Recipient;
  templateKey: string;
  variables?: TemplateVariables;
  /** Overrides the recipient's language. */
  language?: string;
  data?: Record<string, string>;
}

export interface SendResult extends SendOutcome {
  /** True when the outcome was stored by an earlier call with the same key. */
  duplicate: boolean;
}

export class InvalidSendRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidSendRequestError';
  }
}

const CONSENT_SKIPS = new Set(['opted_out', 'no_opt_in']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Sends one logical message through the first channel that works. Call it from a
 * durable workflow step after the business transaction commits. It starts no queues
 * or timers, and it never throws for a delivery problem: read `status` and `retryable`.
 */
export async function sendNotification(deps: NotifyDeps, request: SendRequest): Promise<SendResult> {
  const rule = deps.routes[request.messageType];
  if (!rule || rule.channels.length === 0) throw new InvalidSendRequestError(`No route for message type ${request.messageType}`);
  if (!request.idempotencyKey || request.idempotencyKey.length > 200) {
    throw new InvalidSendRequestError('idempotencyKey must be 1 to 200 characters');
  }
  if (!request.tenantId) throw new InvalidSendRequestError('tenantId is required');

  const now = deps.now ?? (() => new Date());
  const claim = await deps.idempotency.begin(request.tenantId, request.idempotencyKey, now(), deps.leaseMs ?? 300_000);
  if (claim.state === 'completed') return { ...claim.outcome, duplicate: true };
  if (claim.state === 'in_progress') {
    return { status: 'in_progress', attempts: [], retryable: true, retryAfterMs: claim.retryAfterMs, duplicate: true };
  }

  let outcome: SendOutcome;
  try {
    outcome = await route(deps, rule, request);
  } catch (error) {
    await deps.idempotency.release(request.tenantId, request.idempotencyKey);
    throw error;
  }

  if (outcome.retryable) await deps.idempotency.release(request.tenantId, request.idempotencyKey);
  else await deps.idempotency.complete(request.tenantId, request.idempotencyKey, outcome);
  return { ...outcome, duplicate: false };
}

/** Binds dependencies once; the returned `send` has the signature a workflow step wants. */
export function createNotifier(deps: NotifyDeps): { send: (request: SendRequest) => Promise<SendResult> } {
  return { send: (request) => sendNotification(deps, request) };
}

async function route(deps: NotifyDeps, rule: RouteRule, request: SendRequest): Promise<SendOutcome> {
  const policy: RetryPolicy = { ...DEFAULT_RETRY_POLICY, ...deps.retry };
  const attempts: ChannelAttempt[] = [];
  let retryAfterMs: number | undefined;

  for (const channel of rule.channels) {
    const prepared = await prepare(deps, rule, request, channel);
    if ('skip' in prepared) {
      attempts.push({ channel, status: 'skipped', reason: prepared.skip });
      continue;
    }
    const delivered = await deliver(deps, policy, prepared.requests);
    if (delivered.ok) {
      attempts.push({ channel, status: 'sent', calls: delivered.calls, providerMessageId: delivered.providerMessageId });
      return { status: 'sent', channel, providerMessageId: delivered.providerMessageId, attempts, retryable: false };
    }
    attempts.push({ channel, status: 'failed', errorClass: delivered.errorClass, reason: delivered.reason, calls: delivered.calls });
    if (RETRYABLE.has(delivered.errorClass)) {
      const wait = computeBackoff(delivered.calls, policy, delivered.retryAfterMs, deps.random);
      retryAfterMs = Math.max(retryAfterMs ?? 0, wait);
    }
  }

  const failed = attempts.filter((a) => a.status === 'failed');
  if (failed.length > 0) {
    const retryable = failed.some((a) => a.errorClass !== undefined && RETRYABLE.has(a.errorClass));
    return { status: 'failed', attempts, retryable, retryAfterMs: retryable ? retryAfterMs : undefined };
  }
  const suppressed = attempts.length > 0 && attempts.every((a) => a.reason !== undefined && CONSENT_SKIPS.has(a.reason));
  return { status: suppressed ? 'suppressed' : 'failed', attempts, retryable: false };
}

type Prepared = { skip: string } | { requests: ProviderRequest[] };

/** Checks provider, address, consent and template for one channel and renders the message. */
async function prepare(deps: NotifyDeps, rule: RouteRule, request: SendRequest, channel: Channel): Promise<Prepared> {
  if (!deps.providers[channel]) return { skip: 'no_provider' };

  const addresses = addressesFor(request.recipient, channel);
  if ('skip' in addresses) return addresses;

  const consent = await deps.consent.get(request.tenantId, request.recipient.id, channel);
  if (consent === 'opted_out' && !rule.overrideOptOut) return { skip: 'opted_out' };
  if (consent === null && rule.requireOptIn) return { skip: 'no_opt_in' };

  let template: Template | null = null;
  const preferred = request.language ?? request.recipient.language;
  for (const language of languageCandidates(preferred, deps.languageFallbacks ?? ['en'])) {
    template = await deps.templates.find(request.tenantId, request.templateKey, language, channel);
    if (template) break;
  }
  if (!template) return { skip: 'no_template' };

  const found = template;
  try {
    const rendered = renderTemplate(found, request.variables ?? {});
    return {
      requests: addresses.to.map((to, index) => ({
        tenantId: request.tenantId,
        channel,
        to,
        subject: rendered.subject,
        body: rendered.body,
        format: rendered.format,
        language: found.language,
        templateKey: request.templateKey,
        providerTemplateId: rendered.providerTemplateId,
        templateParameters: rendered.templateParameters,
        regulatory: rendered.regulatory,
        idempotencyKey: addresses.to.length > 1 ? `${request.idempotencyKey}:${channel}:${index}` : `${request.idempotencyKey}:${channel}`,
        data: request.data,
      })),
    };
  } catch (error) {
    if (error instanceof MissingVariableError) return { skip: `template_variable_missing:${error.variable}` };
    throw error;
  }
}

function addressesFor(recipient: Recipient, channel: Channel): { skip: string } | { to: string[] } {
  switch (channel) {
    case 'email':
      if (!recipient.email) return { skip: 'no_address' };
      return EMAIL.test(recipient.email) ? { to: [recipient.email] } : { skip: 'invalid_address' };
    case 'sms':
    case 'whatsapp': {
      if (!recipient.phone) return { skip: 'no_address' };
      const phone = normalizeE164(recipient.phone);
      return phone ? { to: [phone] } : { skip: 'invalid_address' };
    }
    case 'push': {
      const tokens = (recipient.pushTokens ?? []).filter((t) => t.length > 0);
      return tokens.length > 0 ? { to: tokens } : { skip: 'no_address' };
    }
  }
}

type Delivery =
  | { ok: true; calls: number; providerMessageId?: string }
  | { ok: false; calls: number; errorClass: ErrorClass; reason: string; retryAfterMs?: number };

/** Sends every request of a channel (one per push token). The channel succeeds if any request does. */
async function deliver(deps: NotifyDeps, policy: RetryPolicy, requests: ProviderRequest[]): Promise<Delivery> {
  let calls = 0;
  let last: Extract<Delivery, { ok: false }> = { ok: false, calls: 0, errorClass: 'permanent', reason: 'no_requests' };
  let firstSuccessId: string | undefined;
  let anySuccess = false;

  for (const request of requests) {
    const result = await callWithRetry(deps, policy, request);
    calls += result.calls;
    if (result.ok) {
      if (!anySuccess) firstSuccessId = result.providerMessageId;
      anySuccess = true;
    } else {
      last = { ...result, calls: 0 };
    }
  }
  if (anySuccess) return { ok: true, calls, providerMessageId: firstSuccessId };
  return { ...last, calls };
}

async function callWithRetry(deps: NotifyDeps, policy: RetryPolicy, request: ProviderRequest): Promise<Delivery> {
  const provider = deps.providers[request.channel];
  if (!provider) return { ok: false, calls: 0, errorClass: 'permanent', reason: 'no_provider' };
  const maxCalls = deps.sleep ? Math.max(1, policy.maxAttempts) : 1;
  for (let call = 1; ; call++) {
    try {
      const result = await provider.send(request);
      return { ok: true, calls: call, providerMessageId: result.providerMessageId };
    } catch (error) {
      const errorClass: ErrorClass = error instanceof ProviderError ? error.errorClass : 'transient';
      const retryAfterMs = error instanceof ProviderError ? error.retryAfterMs : undefined;
      if (RETRYABLE.has(errorClass) && call < maxCalls && deps.sleep) {
        await deps.sleep(computeBackoff(call, policy, retryAfterMs, deps.random));
        continue;
      }
      return { ok: false, calls: call, errorClass, retryAfterMs, reason: errorClass };
    }
  }
}
