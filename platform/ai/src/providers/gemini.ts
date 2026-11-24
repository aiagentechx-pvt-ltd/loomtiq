/**
 * Google Gemini adapter over the generateContent API. Text only; tool calling is not
 * supported here, so the router skips this provider for requests that carry tools.
 */

import type {
  ChatProvider,
  ChatResponse,
  FinishReason,
  ProviderCallContext,
  ProviderRequest,
  StreamEvent,
  TokenUsage,
} from '../types';
import { ProviderError } from '../types';
import type { FetchLike, ProviderOptions } from './http';
import { asArray, asRecord, num, parseJsonObject, postJson, readJson, resolveFetch, sseData, str, trimSlash } from './http';

const DEFAULT_ENDPOINT = 'https://generativelanguage.googleapis.com';

export class GeminiProvider implements ChatProvider {
  readonly name = 'gemini' as const;
  readonly supportsTools = false;
  private readonly fetchImpl: FetchLike;

  constructor(options: ProviderOptions = {}) {
    this.fetchImpl = resolveFetch(options);
  }

  async complete(req: ProviderRequest, ctx: ProviderCallContext): Promise<ChatResponse> {
    const start = Date.now();
    const res = await this.send(req, ctx, false);
    const json = await readJson(res, this.name);
    const candidate = asRecord(asArray(json.candidates)[0]);
    return {
      text: textOf(candidate),
      toolCalls: [],
      finishReason: mapFinish(str(candidate.finishReason)),
      usage: usageOf(asRecord(json.usageMetadata)),
      provider: this.name,
      model: req.model,
      latencyMs: Date.now() - start,
    };
  }

  async *stream(req: ProviderRequest, ctx: ProviderCallContext): AsyncGenerator<StreamEvent> {
    const res = await this.send(req, ctx, true);
    let finish: FinishReason = 'unknown';
    let usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    for await (const sseChunk of sseData(res, this.name)) {
      const ev = parseJsonObject(sseChunk);
      const candidate = asRecord(asArray(ev.candidates)[0]);
      const text = textOf(candidate);
      if (text) yield { type: 'text_delta', text };
      const reason = str(candidate.finishReason);
      if (reason) finish = mapFinish(reason);
      if (ev.usageMetadata) usage = usageOf(asRecord(ev.usageMetadata));
    }
    yield { type: 'done', finishReason: finish, usage, model: req.model };
  }

  private async send(req: ProviderRequest, ctx: ProviderCallContext, stream: boolean): Promise<Response> {
    if ((req.tools && req.tools.length > 0) || req.messages.some((m) => typeof m.content !== 'string' && m.content.some((b) => b.type !== 'text'))) {
      throw new ProviderError('gemini adapter does not support tool calling', this.name, 'unsupported');
    }
    const flat = (c: ProviderRequest['messages'][number]['content']): string =>
      typeof c === 'string' ? c : c.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const system = req.messages.filter((m) => m.role === 'system').map((m) => flat(m.content));
    const contents = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: flat(m.content) }] }));
    const generationConfig: Record<string, unknown> = {};
    if (req.maxTokens !== undefined) generationConfig.maxOutputTokens = req.maxTokens;
    if (req.temperature !== undefined) generationConfig.temperature = req.temperature;
    if (req.stop && req.stop.length > 0) generationConfig.stopSequences = req.stop;
    const body: Record<string, unknown> = { contents, generationConfig };
    if (system.length > 0) body.systemInstruction = { parts: [{ text: system.join('\n\n') }] };
    const base = trimSlash(ctx.endpointUrl ?? DEFAULT_ENDPOINT);
    const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const url = `${base}/v1beta/models/${encodeURIComponent(req.model)}:${method}`;
    return postJson(this.fetchImpl, this.name, url, { 'x-goog-api-key': ctx.apiKey }, body, ctx.signal);
  }
}

function textOf(candidate: Record<string, unknown>): string {
  return asArray(asRecord(candidate.content).parts)
    .map((p) => str(asRecord(p).text))
    .join('');
}

function usageOf(u: Record<string, unknown>): TokenUsage {
  return {
    inputTokens: num(u.promptTokenCount),
    // Thinking tokens are billed as output.
    outputTokens: num(u.candidatesTokenCount) + num(u.thoughtsTokenCount),
  };
}

function mapFinish(reason: string): FinishReason {
  switch (reason) {
    case 'STOP':
      return 'stop';
    case 'MAX_TOKENS':
      return 'length';
    case 'SAFETY':
    case 'RECITATION':
    case 'BLOCKLIST':
    case 'PROHIBITED_CONTENT':
      return 'content_filter';
    default:
      return 'unknown';
  }
}
