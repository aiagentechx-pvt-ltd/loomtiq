/**
 * OpenAI Chat Completions adapter, plus Azure OpenAI and a generic OpenAI compatible
 * endpoint (vLLM, Ollama, a proxy) that share the same wire shape.
 *
 * These adapters carry text only. A request with tools or tool blocks is refused with an
 * `unsupported` error, and the router skips such steps when the request needs tools.
 */

import type {
  ChatMessage,
  ChatProvider,
  ChatResponse,
  FinishReason,
  ProviderCallContext,
  ProviderName,
  ProviderRequest,
  StreamEvent,
  TokenUsage,
} from '../types';
import { ProviderError } from '../types';
import type { FetchLike, ProviderOptions } from './http';
import { asArray, asRecord, num, parseJsonObject, postJson, readJson, resolveFetch, sseData, str, trimSlash } from './http';

interface Flavor {
  url(req: ProviderRequest, ctx: ProviderCallContext): string;
  headers(ctx: ProviderCallContext): Record<string, string>;
  /** Whether the model goes in the body (false for Azure, where the URL names the deployment). */
  modelInBody: boolean;
  maxTokensField: 'max_tokens' | 'max_completion_tokens';
  streamUsage: boolean;
}

abstract class OpenAiFamilyProvider implements ChatProvider {
  readonly supportsTools = false;
  protected readonly fetchImpl: FetchLike;

  protected constructor(
    readonly name: ProviderName,
    private readonly flavor: Flavor,
    options: ProviderOptions,
  ) {
    this.fetchImpl = resolveFetch(options);
  }

  async complete(req: ProviderRequest, ctx: ProviderCallContext): Promise<ChatResponse> {
    const start = Date.now();
    const res = await this.send(req, ctx, false);
    const json = await readJson(res, this.name);
    const choice = asRecord(asArray(json.choices)[0]);
    return {
      text: str(asRecord(choice.message).content),
      toolCalls: [],
      finishReason: mapFinish(str(choice.finish_reason)),
      usage: usageOf(asRecord(json.usage)),
      provider: this.name,
      model: str(json.model) || req.model,
      latencyMs: Date.now() - start,
    };
  }

  async *stream(req: ProviderRequest, ctx: ProviderCallContext): AsyncGenerator<StreamEvent> {
    const res = await this.send(req, ctx, true);
    let finish: FinishReason = 'unknown';
    let usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    let model = req.model;
    for await (const data of sseData(res, this.name)) {
      const ev = parseJsonObject(data);
      model = str(ev.model) || model;
      const choice = asRecord(asArray(ev.choices)[0]);
      const text = str(asRecord(choice.delta).content);
      if (text) yield { type: 'text_delta', text };
      const reason = str(choice.finish_reason);
      if (reason) finish = mapFinish(reason);
      if (ev.usage) usage = usageOf(asRecord(ev.usage));
    }
    yield { type: 'done', finishReason: finish, usage, model };
  }

  private async send(req: ProviderRequest, ctx: ProviderCallContext, stream: boolean): Promise<Response> {
    if ((req.tools && req.tools.length > 0) || req.messages.some((m) => typeof m.content !== 'string' && m.content.some((b) => b.type !== 'text'))) {
      throw new ProviderError(`${this.name} adapter does not support tool calling`, this.name, 'unsupported');
    }
    const body: Record<string, unknown> = {
      messages: req.messages.map(toWireMessage),
    };
    if (this.flavor.modelInBody) body.model = req.model;
    if (req.maxTokens !== undefined) body[this.flavor.maxTokensField] = req.maxTokens;
    if (req.temperature !== undefined) body.temperature = req.temperature;
    if (req.stop && req.stop.length > 0) body.stop = req.stop;
    if (stream) {
      body.stream = true;
      if (this.flavor.streamUsage) body.stream_options = { include_usage: true };
    }
    return postJson(this.fetchImpl, this.name, this.flavor.url(req, ctx), this.flavor.headers(ctx), body, ctx.signal);
  }
}

function toWireMessage(m: ChatMessage): { role: string; content: string } {
  const content = typeof m.content === 'string' ? m.content : m.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  return { role: m.role, content };
}

function usageOf(u: Record<string, unknown>): TokenUsage {
  return { inputTokens: num(u.prompt_tokens), outputTokens: num(u.completion_tokens) };
}

function mapFinish(reason: string): FinishReason {
  switch (reason) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    case 'tool_calls':
    case 'function_call':
      return 'tool_call';
    case 'content_filter':
      return 'content_filter';
    default:
      return 'unknown';
  }
}

function bearer(ctx: ProviderCallContext): Record<string, string> {
  const h: Record<string, string> = { authorization: `Bearer ${ctx.apiKey}` };
  if (ctx.organizationId) h['openai-organization'] = ctx.organizationId;
  return h;
}

export class OpenAiProvider extends OpenAiFamilyProvider {
  constructor(options: ProviderOptions = {}) {
    super(
      'openai',
      {
        url: (_req, ctx) => `${trimSlash(ctx.endpointUrl ?? 'https://api.openai.com')}/v1/chat/completions`,
        headers: bearer,
        modelInBody: true,
        maxTokensField: 'max_completion_tokens',
        streamUsage: true,
      },
      options,
    );
  }
}

export class AzureOpenAiProvider extends OpenAiFamilyProvider {
  constructor(options: ProviderOptions = {}) {
    super(
      'azure-openai',
      {
        url: (req, ctx) => {
          if (!ctx.endpointUrl) throw new ProviderError('Azure OpenAI needs the resource endpoint URL', 'azure-openai', 'bad_request');
          const version = ctx.apiVersion ?? '2024-10-21';
          return `${trimSlash(ctx.endpointUrl)}/openai/deployments/${encodeURIComponent(req.model)}/chat/completions?api-version=${encodeURIComponent(version)}`;
        },
        headers: (ctx) => ({ 'api-key': ctx.apiKey }),
        modelInBody: false,
        maxTokensField: 'max_completion_tokens',
        streamUsage: true,
      },
      options,
    );
  }
}

/** For vLLM, Ollama, LiteLLM and other servers that speak the Chat Completions shape. */
export class OpenAiCompatibleProvider extends OpenAiFamilyProvider {
  constructor(options: ProviderOptions = {}) {
    super(
      'openai-compatible',
      {
        url: (_req, ctx) => {
          if (!ctx.endpointUrl) throw new ProviderError('The endpoint URL is required', 'openai-compatible', 'bad_request');
          return `${trimSlash(ctx.endpointUrl)}/v1/chat/completions`;
        },
        headers: bearer,
        modelInBody: true,
        maxTokensField: 'max_tokens',
        streamUsage: false,
      },
      options,
    );
  }
}
