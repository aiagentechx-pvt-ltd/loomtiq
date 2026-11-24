import { randomBytes } from 'node:crypto';
import {
  AiRouter,
  createTenantKey,
  InMemoryConfigStore,
  InMemoryTenantKeyStore,
  InMemoryUsageLog,
  LocalKms,
  ProviderError,
  ProviderRegistry,
  sealApiKey,
} from '../src';
import type {
  CallContext,
  ChatProvider,
  ChatResponse,
  CostCaps,
  ProviderCallContext,
  ProviderName,
  ProviderRequest,
  RouterOptions,
  RouteStep,
  StreamEvent,
  ToolCall,
} from '../src';

export type Action = ChatResponse | ProviderError | Error | 'hang';

export function okResponse(partial: Partial<ChatResponse> = {}): ChatResponse {
  return {
    text: 'ok',
    toolCalls: [],
    finishReason: 'stop',
    usage: { inputTokens: 1000, outputTokens: 500 },
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    latencyMs: 5,
    ...partial,
  };
}

/** A provider that plays back scripted actions and records what it was asked. */
export class FakeProvider implements ChatProvider {
  readonly requests: ProviderRequest[] = [];
  readonly contexts: ProviderCallContext[] = [];
  private readonly script: Action[];
  streamEvents: StreamEvent[] | undefined;

  constructor(
    readonly name: ProviderName,
    script: Action[] = [],
    readonly supportsTools = true,
  ) {
    this.script = [...script];
  }

  private next(): Action {
    return this.script.length > 1 ? (this.script.shift() as Action) : (this.script[0] ?? okResponse({ provider: this.name }));
  }

  async complete(request: ProviderRequest, ctx: ProviderCallContext): Promise<ChatResponse> {
    this.requests.push(request);
    this.contexts.push(ctx);
    const action = this.next();
    if (action === 'hang') return new Promise<ChatResponse>(() => undefined);
    if (action instanceof Error) throw action;
    return { ...action, provider: this.name };
  }

  async *stream(request: ProviderRequest, ctx: ProviderCallContext): AsyncGenerator<StreamEvent> {
    this.requests.push(request);
    this.contexts.push(ctx);
    const action = this.next();
    if (action instanceof Error) throw action;
    if (action === 'hang') await new Promise<void>(() => undefined);
    if (this.streamEvents) {
      for (const e of this.streamEvents) {
        if (e.type === 'text_delta' && e.text === '__throw__') throw new ProviderError('mid stream', this.name, 'network');
        yield e;
      }
      return;
    }
    const r = action as ChatResponse;
    yield { type: 'text_delta', text: r.text };
    yield { type: 'done', finishReason: r.finishReason, usage: r.usage, model: r.model };
  }
}

export const err = (kind: ProviderError['kind'], provider: ProviderName = 'anthropic', retryAfterMs?: number): ProviderError =>
  new ProviderError(`${kind} failure`, provider, kind, undefined, retryAfterMs);

export const ctxFor = (tenantId: string, feature = 'assist.chat', userId = 'user-1'): CallContext => ({
  tenantId,
  userId,
  feature,
  requestId: 'req-1',
});

export const toolCall = (name: string): ToolCall => ({ id: 't1', name, input: { a: 1 } });

export interface World {
  router: AiRouter;
  config: InMemoryConfigStore;
  usage: InMemoryUsageLog;
  keys: InMemoryTenantKeyStore;
  kms: LocalKms;
  providers: Record<string, FakeProvider>;
  sleeps: number[];
  addTenant(tenantId: string): Promise<void>;
  addCredential(tenantId: string, id: string, provider: ProviderName, extra?: { endpointUrl?: string; active?: boolean }): Promise<void>;
}

export async function makeWorld(
  fakes: FakeProvider[],
  options: RouterOptions = {},
): Promise<World> {
  const kms = new LocalKms(randomBytes(32).toString('base64'));
  const config = new InMemoryConfigStore();
  const usage = new InMemoryUsageLog();
  const keys = new InMemoryTenantKeyStore();
  const registry = new ProviderRegistry();
  const providers: Record<string, FakeProvider> = {};
  for (const f of fakes) {
    registry.register(f);
    providers[f.name] = f;
  }
  const sleeps: number[] = [];
  const router = new AiRouter(
    { config, keys, kms, usage, providers: registry },
    { sleep: async (ms) => void sleeps.push(ms), ...options },
  );
  return {
    router,
    config,
    usage,
    keys,
    kms,
    providers,
    sleeps,
    async addTenant(tenantId) {
      keys.set(tenantId, await createTenantKey(kms));
    },
    async addCredential(tenantId, id, provider, extra = {}) {
      const wrapped = await keys.getWrappedDek(tenantId);
      if (!wrapped) throw new Error('add the tenant first');
      config.setCredential({
        id,
        tenantId,
        provider,
        apiKeyCiphertext: await sealApiKey(kms, wrapped, tenantId, id, `secret-key-of-${tenantId}-${id}`),
        endpointUrl: extra.endpointUrl,
        active: extra.active ?? true,
      });
    },
  };
}

/** One tenant, with chain steps for the given credentials (credential id equals provider name). */
export async function singleTenantWorld(
  fakes: FakeProvider[],
  steps: RouteStep[],
  opts: { caps?: CostCaps; routerOptions?: RouterOptions; retry?: { maxRetries?: Record<string, number> }; timeoutMs?: number } = {},
): Promise<World> {
  const world = await makeWorld(fakes, opts.routerOptions);
  await world.addTenant('t1');
  for (const f of fakes) await world.addCredential('t1', f.name, f.name);
  world.config.setRoute('t1', 'assist.chat', {
    steps,
    timeoutMs: opts.timeoutMs,
    retry: opts.retry as never,
  });
  if (opts.caps) world.config.setCaps('t1', '*', opts.caps);
  return world;
}

export const step = (credentialId: string, model = 'claude-opus-5-5'): RouteStep => ({ credentialId, model });

export const userMessage = (content: string) => ({ messages: [{ role: 'user' as const, content }] });
