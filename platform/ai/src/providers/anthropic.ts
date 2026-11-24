/**
 * Anthropic Claude adapter over the Messages API (the default provider).
 *
 * - System messages go in the dedicated `system` field.
 * - Tool definitions are sent as `tools`; `tool_use` blocks come back as `toolCalls`, and
 *   the host returns results as `tool_result` blocks in a `user` message. The adapter never
 *   runs a tool and never forces one (`tool_choice` is `auto` or `none` only).
 * - `thinking` is left unset: current models think adaptively by default.
 * - `temperature` is dropped for models that reject sampling parameters.
 * - The server side refusal fallback is opt-in (`refusalFallback: true`). It lets the API
 *   re-run a refused turn on another model. It is off by default because its request
 *   shape has not yet been tested against the live API.
 * - Input tokens include cache writes and cache reads, so cost is never undercounted.
 *
 * Wire details follow the Messages API; a plain `fetch` is used so the adapter can be
 * tested with a fake and carries no SDK dependency.
 */

import type {
  ChatProvider,
  ChatResponse,
  ContentBlock,
  FinishReason,
  ProviderCallContext,
  ProviderRequest,
  StreamEvent,
  TokenUsage,
  ToolCall,
} from '../types';
import { ProviderError } from '../types';
import type { FetchLike, ProviderOptions } from './http';
import { asArray, asRecord, num, parseJsonObject, postJson, readJson, resolveFetch, sseData, str, trimSlash } from './http';

const DEFAULT_ENDPOINT = 'https://api.anthropic.com';
const API_VERSION = '2023-06-01';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const FALLBACK_MODELS = /^claude-(opus-5(-5)?|sonnet-5-5|fable-5-[12]|mythos-5-[12])$/;
const NO_SAMPLING_MODELS = /^claude-(opus-(5|4-[6-9])|sonnet-(5|4-6)|haiku-5|fable|mythos)/;
const NON_STREAM_MAX_TOKENS = 16_000;
const STREAM_MAX_TOKENS = 64_000;

export interface AnthropicOptions extends ProviderOptions {
  refusalFallback?: boolean;
}

export class AnthropicProvider implements ChatProvider {
  readonly name = 'anthropic' as const;
  readonly supportsTools = true;
  private readonly fetchImpl: FetchLike;
  private readonly refusalFallback: boolean;

  constructor(options: AnthropicOptions = {}) {
    this.fetchImpl = resolveFetch(options);
    this.refusalFallback = options.refusalFallback ?? false;
  }

  async complete(req: ProviderRequest, ctx: ProviderCallContext): Promise<ChatResponse> {
    const start = Date.now();
    const res = await this.send(req, ctx, false);
    const json = await readJson(res, this.name);
    const content = asArray(json.content).map(asRecord);
    const text = content
      .filter((b) => b.type === 'text')
      .map((b) => str(b.text))
      .join('');
    const toolCalls: ToolCall[] = content
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: str(b.id), name: str(b.name), input: asRecord(b.input) }));
    return {
      text,
      toolCalls,
      finishReason: mapStop(str(json.stop_reason)),
      usage: usageOf(asRecord(json.usage)),
      provider: this.name,
      model: str(json.model) || req.model,
      latencyMs: Date.now() - start,
    };
  }

  async *stream(req: ProviderRequest, ctx: ProviderCallContext): AsyncGenerator<StreamEvent> {
    const res = await this.send(req, ctx, true);
    let model = req.model;
    let finish: FinishReason = 'unknown';
    const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    const tools = new Map<number, { id: string; name: string; json: string }>();

    for await (const data of sseData(res, this.name)) {
      const ev = parseJsonObject(data);
      switch (ev.type) {
        case 'message_start': {
          const message = asRecord(ev.message);
          model = str(message.model) || model;
          Object.assign(usage, usageOf(asRecord(message.usage)));
          break;
        }
        case 'content_block_start': {
          const block = asRecord(ev.content_block);
          if (block.type === 'tool_use') {
            tools.set(num(ev.index), { id: str(block.id), name: str(block.name), json: '' });
          }
          break;
        }
        case 'content_block_delta': {
          const delta = asRecord(ev.delta);
          if (delta.type === 'text_delta') {
            yield { type: 'text_delta', text: str(delta.text) };
          } else if (delta.type === 'input_json_delta') {
            const tool = tools.get(num(ev.index));
            if (tool) tool.json += str(delta.partial_json);
          }
          break;
        }
        case 'content_block_stop': {
          const tool = tools.get(num(ev.index));
          if (tool) {
            tools.delete(num(ev.index));
            yield { type: 'tool_call', call: { id: tool.id, name: tool.name, input: parseJsonObject(tool.json) } };
          }
          break;
        }
        case 'message_delta': {
          const stop = mapStop(str(asRecord(ev.delta).stop_reason));
          if (stop !== 'unknown') finish = stop;
          const out = num(asRecord(ev.usage).output_tokens);
          if (out > 0) usage.outputTokens = out;
          break;
        }
        case 'error': {
          const err = asRecord(ev.error);
          const overloaded = str(err.type) === 'overloaded_error' || str(err.type) === 'api_error';
          throw new ProviderError(`anthropic stream error: ${str(err.message)}`, this.name, overloaded ? 'server' : 'unknown');
        }
        default:
          break;
      }
    }
    yield { type: 'done', finishReason: finish, usage, model };
  }

  private async send(req: ProviderRequest, ctx: ProviderCallContext, stream: boolean): Promise<Response> {
    const base = trimSlash(ctx.endpointUrl ?? DEFAULT_ENDPOINT);
    const useFallback = this.refusalFallback && FALLBACK_MODELS.test(req.model);
    const headers: Record<string, string> = { 'x-api-key': ctx.apiKey, 'anthropic-version': API_VERSION };
    if (useFallback) headers['anthropic-beta'] = FALLBACK_BETA;
    const url = `${base}/v1/messages${useFallback ? '?beta=true' : ''}`;
    return postJson(this.fetchImpl, this.name, url, headers, buildBody(req, stream, useFallback), ctx.signal);
  }
}

function buildBody(req: ProviderRequest, stream: boolean, useFallback: boolean): Record<string, unknown> {
  const system: string[] = [];
  const messages: { role: 'user' | 'assistant'; content: unknown[] | string }[] = [];
  for (const m of req.messages) {
    if (m.role === 'system') {
      system.push(typeof m.content === 'string' ? m.content : textOf(m.content));
      continue;
    }
    messages.push({ role: m.role, content: typeof m.content === 'string' ? m.content : m.content.map(toWireBlock) });
  }
  const body: Record<string, unknown> = {
    model: req.model,
    max_tokens: req.maxTokens ?? (stream ? STREAM_MAX_TOKENS : NON_STREAM_MAX_TOKENS),
    messages,
  };
  if (system.length > 0) body.system = system.join('\n\n');
  if (req.stop && req.stop.length > 0) body.stop_sequences = req.stop;
  if (req.temperature !== undefined && !NO_SAMPLING_MODELS.test(req.model)) body.temperature = req.temperature;
  if (req.effort) body.output_config = { effort: req.effort };
  if (req.tools && req.tools.length > 0) {
    body.tools = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
  }
  if (req.toolChoice && (req.tools?.length ?? 0) > 0) body.tool_choice = { type: req.toolChoice };
  if (stream) body.stream = true;
  if (useFallback) body.fallbacks = 'default';
  return body;
}

function textOf(blocks: ContentBlock[]): string {
  return blocks.map((b) => (b.type === 'text' ? b.text : '')).join('');
}

function toWireBlock(b: ContentBlock): Record<string, unknown> {
  switch (b.type) {
    case 'text':
      return { type: 'text', text: b.text };
    case 'tool_use':
      return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
    case 'tool_result':
      return { type: 'tool_result', tool_use_id: b.toolUseId, content: b.content, ...(b.isError ? { is_error: true } : {}) };
  }
}

function usageOf(u: Record<string, unknown>): TokenUsage {
  const read = num(u.cache_read_input_tokens);
  return {
    inputTokens: num(u.input_tokens) + num(u.cache_creation_input_tokens) + read,
    outputTokens: num(u.output_tokens),
    ...(read > 0 ? { cacheReadTokens: read } : {}),
  };
}

function mapStop(reason: string): FinishReason {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return 'stop';
    case 'max_tokens':
      return 'length';
    case 'tool_use':
      return 'tool_call';
    case 'refusal':
      return 'content_filter';
    default:
      return 'unknown';
  }
}
