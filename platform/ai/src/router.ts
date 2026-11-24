/**
 * The router turns (tenant, user, feature, request) into a model response.
 *
 * Per call it:
 *   1. Loads the tenant's route for the feature (an ordered fallback chain).
 *   2. Redacts personal data from the request before anything leaves the process.
 *   3. For each step: loads the tenant's credential, opens its API key, checks the
 *      endpoint with the SSRF guard, checks the cost caps, calls the provider with a
 *      timeout, retries by error class, and moves to the next step when the error class
 *      allows it.
 *   4. Appends one usage record per attempt. Records never hold prompt or completion text.
 *
 * Cost caps fail closed: when the tenant or feature cap is reached, or spend cannot be
 * read, or a capped call targets an unpriced model, the call is refused and the chain is
 * not walked, because every step bills the same tenant. Concurrent calls can overshoot a
 * cap by the calls already in flight.
 */

import { addDecimal, gte } from './decimal';
import { assertSafeEndpointUrlResolved, assertSafeEndpointUrl } from './ssrf';
import type { HostLookup, SsrfOptions } from './ssrf';
import { openApiKey } from './encryption';
import type { KmsClient } from './encryption';
import type { AiConfigStore, RetryPolicy, Route, RouteStep, StoredCredential, TenantKeyStore, UsageLog, UsageOutcome } from './ports';
import { computeCost, StaticPricing } from './pricing';
import type { PricingResolver } from './pricing';
import type { ProviderRegistry } from './providers';
import { Redactor } from './redaction';
import type { RedactionSession } from './redaction';
import {
  AllProvidersFailedError,
  ConfigurationError,
  CostCapReachedError,
  GatewayError,
  ProviderError,
  RoutingNotConfiguredError,
} from './types';
import type {
  CallContext,
  ChatMessage,
  ChatProvider,
  ChatRequest,
  ChatResponse,
  ContentBlock,
  ProviderRequest,
  StreamEvent,
  TokenUsage,
  ToolCall,
} from './types';

const ZERO = '0.000000000';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_RETRY: Required<Pick<RetryPolicy, 'baseDelayMs' | 'maxDelayMs'>> & { maxRetries: NonNullable<RetryPolicy['maxRetries']> } = {
  maxRetries: { rate_limit: 2, server: 2, timeout: 1, network: 2 },
  baseDelayMs: 500,
  maxDelayMs: 8_000,
};
/** Error kinds after which the next step of the chain is tried. Others fail the call. */
const FALLBACK_KINDS = new Set(['rate_limit', 'server', 'timeout', 'network', 'auth', 'unsupported']);

export interface RouterDeps {
  config: AiConfigStore;
  keys: TenantKeyStore;
  kms: KmsClient;
  usage: UsageLog;
  providers: ProviderRegistry;
}

export interface RouterOptions {
  pricing?: PricingResolver;
  /** Redaction is on unless set to false. */
  redact?: boolean;
  redactor?: Redactor;
  /** Put original values back where the model echoed a redaction token. Off by default. */
  restoreTokens?: boolean;
  ssrf?: SsrfOptions;
  /** When set, endpoint host names are also resolved and every address is checked. */
  lookup?: HostLookup;
  defaultTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** Called when the usage log cannot be written. A failed write never masks the model result. */
  onLogError?: (err: unknown) => void;
}

interface ResolvedStep {
  step: RouteStep;
  credential: StoredCredential;
  provider: ChatProvider;
  apiKey: string;
  request: ProviderRequest;
}

export class AiRouter {
  private readonly pricing: PricingResolver;
  private readonly redactor: Redactor;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => Date;

  constructor(
    private readonly deps: RouterDeps,
    private readonly options: RouterOptions = {},
  ) {
    this.pricing = options.pricing ?? new StaticPricing();
    this.redactor = options.redactor ?? new Redactor();
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? (() => new Date());
  }

  async complete(ctx: CallContext, request: ChatRequest): Promise<ChatResponse> {
    const { route, session, redacted } = await this.prepare(ctx, request);
    const timeoutMs = route.timeoutMs ?? this.options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    let attempts = 0;
    let lastError: unknown;

    for (const step of route.steps) {
      const resolved = await this.resolveStep(ctx, step, redacted, (e) => (lastError = e));
      if (!resolved) continue;
      const retries = new Map<string, number>();
      for (;;) {
        await this.guardCaps(ctx, resolved);
        attempts += 1;
        const started = Date.now();
        try {
          const response = await this.withTimeout(timeoutMs, resolved.provider.name, (signal) =>
            resolved.provider.complete(resolved.request, this.callContext(resolved, signal)),
          );
          const cost = await this.cost(response.model, step.model, response.usage);
          await this.record(ctx, resolved, 'success', response.usage, cost, response.latencyMs, response.model);
          return session ? this.restoreResponse(session, response) : response;
        } catch (err) {
          const perr = toProviderError(err, resolved.provider.name);
          await this.record(ctx, resolved, outcomeOf(perr), undefined, ZERO, Date.now() - started, step.model, perr.kind);
          lastError = perr;
          const delay = this.retryDelay(route.retry, perr, retries);
          if (delay !== null) {
            await this.sleep(delay);
            continue;
          }
          if (!FALLBACK_KINDS.has(perr.kind)) throw perr;
          break;
        }
      }
    }
    throw new AllProvidersFailedError(attempts, lastError);
  }

  /**
   * Stream a response. Fallback and retry happen only before the first event reaches the
   * caller; an error after that is thrown, because a half delivered answer cannot be
   * replaced. The timeout applies to the first event.
   */
  async *stream(ctx: CallContext, request: ChatRequest): AsyncGenerator<StreamEvent> {
    const { route, session, redacted } = await this.prepare(ctx, request);
    const timeoutMs = route.timeoutMs ?? this.options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    let attempts = 0;
    let lastError: unknown;

    for (const step of route.steps) {
      const resolved = await this.resolveStep(ctx, step, redacted, (e) => (lastError = e));
      if (!resolved) continue;
      const retries = new Map<string, number>();
      for (;;) {
        await this.guardCaps(ctx, resolved);
        attempts += 1;
        const started = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let delivered = false;
        let logged = false;
        try {
          const iterator = resolved.provider.stream(resolved.request, this.callContext(resolved, controller.signal));
          for await (const event of iterator) {
            if (!delivered) clearTimeout(timer);
            delivered = true;
            if (event.type === 'done') {
              const cost = await this.cost(event.model, step.model, event.usage);
              logged = true;
              await this.record(ctx, resolved, 'success', event.usage, cost, Date.now() - started, event.model);
              yield event;
              return;
            }
            yield session ? restoreEvent(session, event) : event;
          }
          throw new ProviderError(`${resolved.provider.name} stream ended without a final event`, resolved.provider.name, 'server');
        } catch (err) {
          const perr = toProviderError(err, resolved.provider.name);
          logged = true;
          await this.record(ctx, resolved, outcomeOf(perr), undefined, ZERO, Date.now() - started, step.model, perr.kind);
          lastError = perr;
          if (delivered) throw perr;
          const delay = this.retryDelay(route.retry, perr, retries);
          if (delay !== null) {
            await this.sleep(delay);
            continue;
          }
          if (!FALLBACK_KINDS.has(perr.kind)) throw perr;
          break;
        } finally {
          clearTimeout(timer);
          if (!logged) {
            // The consumer stopped early. Usage is unknown, so the attempt is logged without tokens.
            await this.record(ctx, resolved, 'error', undefined, ZERO, Date.now() - started, step.model, 'aborted');
          }
        }
      }
    }
    throw new AllProvidersFailedError(attempts, lastError);
  }

  // ---- internals ---------------------------------------------------------------

  private async prepare(
    ctx: CallContext,
    request: ChatRequest,
  ): Promise<{ route: Route; session: RedactionSession | undefined; redacted: ChatRequest }> {
    if (!ctx.tenantId || !ctx.userId || !ctx.feature) {
      throw new GatewayError('A call needs a tenant id, a user id and a feature', 'AI_CONTEXT_REQUIRED');
    }
    const route = await this.deps.config.getRoute(ctx.tenantId, ctx.feature);
    if (!route || route.steps.length === 0) throw new RoutingNotConfiguredError(ctx.tenantId, ctx.feature);
    if (this.options.redact === false) return { route, session: undefined, redacted: request };
    const session = this.redactor.session();
    const redacted: ChatRequest = { ...request, messages: request.messages.map((m) => redactMessage(session, m)) };
    return { route, session: this.options.restoreTokens && session.hasTokens ? session : undefined, redacted };
  }

  /** Returns null (after noting the error) when the step cannot be used and the next one should be tried. */
  private async resolveStep(
    ctx: CallContext,
    step: RouteStep,
    request: ChatRequest,
    note: (err: unknown) => void,
  ): Promise<ResolvedStep | null> {
    try {
      const credential = await this.deps.config.getCredential(ctx.tenantId, step.credentialId);
      if (!credential || credential.tenantId !== ctx.tenantId || !credential.active) {
        throw new ConfigurationError(`Credential ${step.credentialId} is missing or inactive`);
      }
      const provider = this.deps.providers.get(credential.provider);
      if (request.tools && request.tools.length > 0 && !provider.supportsTools) {
        throw new ConfigurationError(`Provider ${provider.name} does not support tools`);
      }
      if (credential.endpointUrl) {
        const ssrf = this.options.ssrf ?? {};
        if (this.options.lookup) await assertSafeEndpointUrlResolved(credential.endpointUrl, this.options.lookup, ssrf);
        else assertSafeEndpointUrl(credential.endpointUrl, ssrf);
      }
      const wrapped = await this.deps.keys.getWrappedDek(ctx.tenantId);
      if (!wrapped) throw new ConfigurationError(`Tenant ${ctx.tenantId} has no data key`);
      const apiKey = await openApiKey(this.deps.kms, wrapped, ctx.tenantId, credential.id, credential.apiKeyCiphertext);
      const { model: _ignored, ...rest } = request;
      const providerRequest: ProviderRequest = {
        ...rest,
        model: step.model,
        maxTokens: step.maxTokens ?? request.maxTokens,
        temperature: step.temperature ?? request.temperature,
      };
      return { step, credential, provider, apiKey, request: providerRequest };
    } catch (err) {
      note(err);
      return null;
    }
  }

  private callContext(r: ResolvedStep, signal: AbortSignal) {
    return {
      apiKey: r.apiKey,
      endpointUrl: r.credential.endpointUrl,
      organizationId: r.credential.organizationId,
      apiVersion: r.credential.apiVersion,
      signal,
    };
  }

  private async withTimeout<T>(ms: number, provider: ProviderError['provider'], run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ProviderError(`${provider} call timed out after ${ms} ms`, provider, 'timeout'));
      }, ms);
    });
    try {
      return await Promise.race([run(controller.signal), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Delay before the next attempt on the same step, or null when retries for this error kind are used up. */
  private retryDelay(policy: RetryPolicy | undefined, err: ProviderError, used: Map<string, number>): number | null {
    const limits = { ...DEFAULT_RETRY.maxRetries, ...policy?.maxRetries };
    const limit = (limits as Record<string, number | undefined>)[err.kind] ?? 0;
    const done = used.get(err.kind) ?? 0;
    if (done >= limit) return null;
    used.set(err.kind, done + 1);
    const base = policy?.baseDelayMs ?? DEFAULT_RETRY.baseDelayMs;
    const max = policy?.maxDelayMs ?? DEFAULT_RETRY.maxDelayMs;
    const backoff = Math.min(max, base * 2 ** done);
    return err.retryAfterMs !== undefined ? Math.min(max, Math.max(err.retryAfterMs, 0)) : backoff;
  }

  private async cost(responseModel: string, stepModel: string, usage: TokenUsage): Promise<string> {
    const price = (await this.pricing.resolve(responseModel)) ?? (await this.pricing.resolve(stepModel));
    return price ? computeCost(price, usage) : ZERO;
  }

  /** Refuse the call when a cap is reached, spend cannot be read, or a capped call has no price. */
  private async guardCaps(ctx: CallContext, r: ResolvedStep): Promise<void> {
    let breach: CostCapReachedError | undefined;
    try {
      const caps = await this.deps.config.getCaps(ctx.tenantId, ctx.feature);
      if (caps.tenantMonthlyUsd === undefined && caps.featureMonthlyUsd === undefined) return;
      if (!(await this.pricing.resolve(r.step.model))) {
        throw new ConfigurationError(`Model ${r.step.model} has no price, so its cost cannot be capped`);
      }
      const n = this.now();
      const since = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1));
      if (caps.tenantMonthlyUsd !== undefined) {
        const spent = await this.deps.usage.spend({ tenantId: ctx.tenantId, since });
        if (gte(spent, caps.tenantMonthlyUsd)) breach = new CostCapReachedError('tenant', caps.tenantMonthlyUsd, spent);
      }
      if (!breach && caps.featureMonthlyUsd !== undefined) {
        const spent = await this.deps.usage.spend({ tenantId: ctx.tenantId, since, feature: ctx.feature });
        if (gte(spent, caps.featureMonthlyUsd)) breach = new CostCapReachedError('feature', caps.featureMonthlyUsd, spent);
      }
    } catch (err) {
      if (err instanceof GatewayError) throw err;
      throw new GatewayError('The cost cap could not be checked, so the call was refused', 'AI_CAP_CHECK_FAILED');
    }
    if (breach) {
      await this.record(ctx, r, 'cost_capped', undefined, ZERO, 0, r.step.model);
      throw breach;
    }
  }

  private async record(
    ctx: CallContext,
    r: ResolvedStep,
    outcome: UsageOutcome,
    usage: TokenUsage | undefined,
    costUsd: string,
    latencyMs: number,
    model: string,
    errorKind?: string,
  ): Promise<void> {
    try {
      await this.deps.usage.append({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        feature: ctx.feature,
        provider: r.provider.name,
        credentialId: r.credential.id,
        model,
        inputTokens: usage?.inputTokens ?? 0,
        outputTokens: usage?.outputTokens ?? 0,
        costUsd: addDecimal(costUsd, '0'),
        latencyMs,
        outcome,
        errorKind,
        requestId: ctx.requestId,
        at: this.now(),
      });
    } catch (err) {
      this.options.onLogError?.(err);
    }
  }

  private restoreResponse(session: RedactionSession, response: ChatResponse): ChatResponse {
    return {
      ...response,
      text: session.restore(response.text),
      toolCalls: response.toolCalls.map((c) => restoreCall(session, c)),
    };
  }
}

function toProviderError(err: unknown, provider: ProviderError['provider']): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return new ProviderError(`${provider} call timed out`, provider, 'timeout');
  }
  return new ProviderError(err instanceof Error ? err.message : 'unknown provider failure', provider, 'unknown');
}

function outcomeOf(err: ProviderError): UsageOutcome {
  if (err.kind === 'rate_limit') return 'rate_limited';
  if (err.kind === 'timeout') return 'timeout';
  return 'error';
}

function mapStrings(value: unknown, fn: (s: string) => string): unknown {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, fn)]));
  }
  return value;
}

function redactMessage(session: RedactionSession, m: ChatMessage): ChatMessage {
  if (typeof m.content === 'string') return { ...m, content: session.redact(m.content) };
  const content: ContentBlock[] = m.content.map((b) => {
    switch (b.type) {
      case 'text':
        return { ...b, text: session.redact(b.text) };
      case 'tool_result':
        return { ...b, content: session.redact(b.content) };
      case 'tool_use':
        return { ...b, input: mapStrings(b.input, (s) => session.redact(s)) as Record<string, unknown> };
    }
  });
  return { ...m, content };
}

function restoreCall(session: RedactionSession, call: ToolCall): ToolCall {
  return { ...call, input: mapStrings(call.input, (s) => session.restore(s)) as Record<string, unknown> };
}

function restoreEvent(session: RedactionSession, event: StreamEvent): StreamEvent {
  if (event.type === 'text_delta') return { ...event, text: session.restore(event.text) };
  if (event.type === 'tool_call') return { ...event, call: restoreCall(session, event.call) };
  return event;
}
