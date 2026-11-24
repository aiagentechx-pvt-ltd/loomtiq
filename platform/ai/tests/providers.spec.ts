import {
  AnthropicProvider,
  AzureOpenAiProvider,
  GeminiProvider,
  OpenAiCompatibleProvider,
  OpenAiProvider,
  ProviderError,
} from '../src';
import type { FetchLike, ProviderRequest, StreamEvent } from '../src';

interface Call {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function fakeFetch(respond: () => Response): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({
      url,
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return respond();
  };
  return { fetch, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function sse(lines: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const l of lines) controller.enqueue(encoder.encode(l));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const ev = (type: string, data: unknown) => `event: ${type}\ndata: ${JSON.stringify({ type, ...(data as object) })}\n\n`;

const request = (over: Partial<ProviderRequest> = {}): ProviderRequest => ({
  model: 'claude-opus-5-5',
  messages: [
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Hi' },
  ],
  ...over,
});

async function collect(it: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

describe('anthropic adapter', () => {
  const message = {
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: 'Hello' }],
    usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 },
  };

  it('sends system, messages and headers, and omits sampling parameters for current models', async () => {
    const { fetch, calls } = fakeFetch(() => json(message));
    const res = await new AnthropicProvider({ fetch }).complete(request({ temperature: 0.2, maxTokens: 100, stop: ['END'] }), { apiKey: 'k' });
    const call = calls[0] as Call;
    expect(call.url).toContain('https://api.anthropic.com/v1/messages');
    expect(call.headers['x-api-key']).toBe('k');
    expect(call.headers['anthropic-version']).toBe('2023-06-01');
    expect(call.body).toMatchObject({ model: 'claude-opus-5-5', max_tokens: 100, system: 'Be brief.', stop_sequences: ['END'] });
    expect(call.body).not.toHaveProperty('temperature');
    expect(call.body).not.toHaveProperty('thinking');
    expect(res.text).toBe('Hello');
    expect(res.usage).toEqual({ inputTokens: 130, outputTokens: 5, cacheReadTokens: 100 });
    expect(res.finishReason).toBe('stop');
  });

  it('keeps temperature for models that still accept it, and skips the fallback request', async () => {
    const { fetch, calls } = fakeFetch(() => json(message));
    await new AnthropicProvider({ fetch }).complete(request({ model: 'claude-haiku-4-5', temperature: 0.2 }), { apiKey: 'k' });
    expect(calls[0]?.body.temperature).toBe(0.2);
    expect(calls[0]?.body).not.toHaveProperty('fallbacks');
  });

  it('requests the refusal fallback for current models only when switched on', async () => {
    const on = fakeFetch(() => json(message));
    await new AnthropicProvider({ fetch: on.fetch, refusalFallback: true }).complete(request(), {
      apiKey: 'k',
    });
    expect(on.calls[0]?.body.fallbacks).toBe('default');
    expect(on.calls[0]?.headers['anthropic-beta']).toBeDefined();
    const off = fakeFetch(() => json(message));
    await new AnthropicProvider({ fetch: off.fetch }).complete(request(), { apiKey: 'k' });
    expect(off.calls[0]?.body).not.toHaveProperty('fallbacks');
    expect(off.calls[0]?.headers['anthropic-beta']).toBeUndefined();
  });

  it('sends tool definitions and returns tool calls', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json({
        ...message,
        stop_reason: 'tool_use',
        content: [
          { type: 'text', text: 'Looking up.' },
          { type: 'tool_use', id: 'toolu_1', name: 'find_item', input: { code: 'A-1' } },
        ],
      }),
    );
    const res = await new AnthropicProvider({ fetch }).complete(
      request({
        tools: [{ name: 'find_item', description: 'Find an item', inputSchema: { type: 'object', properties: { code: { type: 'string' } } } }],
        toolChoice: 'auto',
      }),
      { apiKey: 'k' },
    );
    expect(calls[0]?.body.tools).toEqual([
      { name: 'find_item', description: 'Find an item', input_schema: { type: 'object', properties: { code: { type: 'string' } } } },
    ]);
    expect(calls[0]?.body.tool_choice).toEqual({ type: 'auto' });
    expect(res.finishReason).toBe('tool_call');
    expect(res.toolCalls).toEqual([{ id: 'toolu_1', name: 'find_item', input: { code: 'A-1' } }]);
  });

  it('maps tool use and tool result blocks back onto the wire', async () => {
    const { fetch, calls } = fakeFetch(() => json(message));
    await new AnthropicProvider({ fetch }).complete(
      request({
        messages: [
          { role: 'user', content: 'find A-1' },
          { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'find_item', input: { code: 'A-1' } }] },
          { role: 'user', content: [{ type: 'tool_result', toolUseId: 'toolu_1', content: 'not found', isError: true }] },
        ],
      }),
      { apiKey: 'k' },
    );
    const messages = calls[0]?.body.messages as { content: unknown }[];
    expect(messages[2]?.content).toEqual([{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'not found', is_error: true }]);
  });

  it('maps a refusal to content_filter', async () => {
    const { fetch } = fakeFetch(() => json({ ...message, stop_reason: 'refusal' }));
    const res = await new AnthropicProvider({ fetch }).complete(request(), { apiKey: 'k' });
    expect(res.finishReason).toBe('content_filter');
  });

  it('classifies HTTP errors and reads retry-after', async () => {
    const limited = fakeFetch(() => json({ error: 'slow down' }, 429, { 'retry-after': '3' }));
    const failure = await new AnthropicProvider({ fetch: limited.fetch }).complete(request(), { apiKey: 'k' }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ProviderError);
    expect(failure).toMatchObject({ kind: 'rate_limit', status: 429, retryAfterMs: 3000 });
    for (const [status, kind] of [[500, 'server'], [401, 'auth'], [400, 'bad_request'], [408, 'timeout']] as const) {
      const f = fakeFetch(() => json({}, status));
      await expect(new AnthropicProvider({ fetch: f.fetch }).complete(request(), { apiKey: 'k' })).rejects.toMatchObject({ kind });
    }
  });

  it('maps network failures and aborts', async () => {
    const down: FetchLike = async () => {
      throw new TypeError('fetch failed');
    };
    await expect(new AnthropicProvider({ fetch: down }).complete(request(), { apiKey: 'k' })).rejects.toMatchObject({ kind: 'network' });
    const aborted: FetchLike = async () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    };
    await expect(new AnthropicProvider({ fetch: aborted }).complete(request(), { apiKey: 'k' })).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('streams text and assembles a tool call from partial JSON', async () => {
    const { fetch, calls } = fakeFetch(() =>
      sse([
        ev('message_start', { message: { model: 'claude-opus-5-5', usage: { input_tokens: 12, output_tokens: 1 } } }),
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Hel' } }),
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'lo' } }),
        ev('content_block_stop', { index: 0 }),
        ev('content_block_start', { index: 1, content_block: { type: 'tool_use', id: 'toolu_9', name: 'find_item' } }),
        ev('content_block_delta', { index: 1, delta: { type: 'input_json_delta', partial_json: '{"code":' } }),
        ev('content_block_delta', { index: 1, delta: { type: 'input_json_delta', partial_json: '"B-2"}' } }),
        ev('content_block_stop', { index: 1 }),
        ev('message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 33 } }),
        ev('message_stop', {}),
      ]),
    );
    const events = await collect(new AnthropicProvider({ fetch }).stream(request(), { apiKey: 'k' }));
    expect(calls[0]?.body.stream).toBe(true);
    expect(events).toEqual([
      { type: 'text_delta', text: 'Hel' },
      { type: 'text_delta', text: 'lo' },
      { type: 'tool_call', call: { id: 'toolu_9', name: 'find_item', input: { code: 'B-2' } } },
      { type: 'done', finishReason: 'tool_call', usage: { inputTokens: 12, outputTokens: 33 }, model: 'claude-opus-5-5' },
    ]);
  });

  it('turns a stream error event into a provider error', async () => {
    const { fetch } = fakeFetch(() => sse([ev('error', { error: { type: 'overloaded_error', message: 'busy' } })]));
    await expect(collect(new AnthropicProvider({ fetch }).stream(request(), { apiKey: 'k' }))).rejects.toMatchObject({ kind: 'server' });
  });
});

describe('openai family adapters', () => {
  const completion = {
    model: 'gpt-4o',
    choices: [{ message: { content: 'Hi there' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 7, completion_tokens: 3 },
  };

  it('openai: bearer auth, model in body, parsed answer', async () => {
    const { fetch, calls } = fakeFetch(() => json(completion));
    const res = await new OpenAiProvider({ fetch }).complete(request({ model: 'gpt-4o', maxTokens: 50 }), { apiKey: 'k', organizationId: 'org-1' });
    const call = calls[0] as Call;
    expect(call.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(call.headers.authorization).toBe('Bearer k');
    expect(call.headers['openai-organization']).toBe('org-1');
    expect(call.body).toMatchObject({ model: 'gpt-4o', max_completion_tokens: 50 });
    expect(res).toMatchObject({ text: 'Hi there', usage: { inputTokens: 7, outputTokens: 3 }, finishReason: 'stop', provider: 'openai' });
  });

  it('azure: deployment in the URL, api-key header, api version', async () => {
    const { fetch, calls } = fakeFetch(() => json(completion));
    await new AzureOpenAiProvider({ fetch }).complete(request({ model: 'my-deploy' }), {
      apiKey: 'k',
      endpointUrl: 'https://demo.openai.azure.com/',
      apiVersion: '2025-01-01',
    });
    const call = calls[0] as Call;
    expect(call.url).toBe('https://demo.openai.azure.com/openai/deployments/my-deploy/chat/completions?api-version=2025-01-01');
    expect(call.headers['api-key']).toBe('k');
    expect(call.body).not.toHaveProperty('model');
  });

  it('azure and compatible require an endpoint URL', async () => {
    const { fetch } = fakeFetch(() => json(completion));
    await expect(new AzureOpenAiProvider({ fetch }).complete(request(), { apiKey: 'k' })).rejects.toMatchObject({ kind: 'bad_request' });
    await expect(new OpenAiCompatibleProvider({ fetch }).complete(request(), { apiKey: 'k' })).rejects.toMatchObject({ kind: 'bad_request' });
  });

  it('compatible: uses the tenant endpoint and max_tokens', async () => {
    const { fetch, calls } = fakeFetch(() => json(completion));
    await new OpenAiCompatibleProvider({ fetch }).complete(request({ model: 'llama', maxTokens: 9 }), {
      apiKey: 'k',
      endpointUrl: 'https://models.example.com',
    });
    expect(calls[0]?.url).toBe('https://models.example.com/v1/chat/completions');
    expect(calls[0]?.body).toMatchObject({ model: 'llama', max_tokens: 9 });
  });

  it('refuses tools with an unsupported error instead of silently dropping them', async () => {
    const { fetch, calls } = fakeFetch(() => json(completion));
    const tools = [{ name: 't', description: 'd', inputSchema: { type: 'object' } }];
    await expect(new OpenAiProvider({ fetch }).complete(request({ tools }), { apiKey: 'k' })).rejects.toMatchObject({ kind: 'unsupported' });
    expect(calls).toHaveLength(0);
  });

  it('streams deltas and final usage', async () => {
    const chunk = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
    const { fetch } = fakeFetch(() =>
      sse([
        chunk({ model: 'gpt-4o', choices: [{ delta: { content: 'A' } }] }),
        chunk({ choices: [{ delta: { content: 'B' }, finish_reason: 'stop' }] }),
        chunk({ choices: [], usage: { prompt_tokens: 4, completion_tokens: 2 } }),
        'data: [DONE]\n\n',
      ]),
    );
    const events = await collect(new OpenAiProvider({ fetch }).stream(request({ model: 'gpt-4o' }), { apiKey: 'k' }));
    expect(events).toEqual([
      { type: 'text_delta', text: 'A' },
      { type: 'text_delta', text: 'B' },
      { type: 'done', finishReason: 'stop', usage: { inputTokens: 4, outputTokens: 2 }, model: 'gpt-4o' },
    ]);
  });
});

describe('gemini adapter', () => {
  it('sends the system instruction, maps roles, and parses usage', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json({
        candidates: [{ content: { parts: [{ text: 'Hel' }, { text: 'lo' }] }, finishReason: 'MAX_TOKENS' }],
        usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 2, thoughtsTokenCount: 4 },
      }),
    );
    const res = await new GeminiProvider({ fetch }).complete(
      request({ model: 'gemini-2.0-flash', messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Yo' }] }),
      { apiKey: 'k' },
    );
    const call = calls[0] as Call;
    expect(call.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent');
    expect(call.headers['x-goog-api-key']).toBe('k');
    expect(call.body.systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] });
    expect((call.body.contents as { role: string }[]).map((c) => c.role)).toEqual(['user', 'model']);
    expect(res).toMatchObject({ text: 'Hello', finishReason: 'length', usage: { inputTokens: 6, outputTokens: 6 } });
  });

  it('streams text', async () => {
    const chunk = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
    const { fetch, calls } = fakeFetch(() =>
      sse([
        chunk({ candidates: [{ content: { parts: [{ text: 'A' }] } }] }),
        chunk({ candidates: [{ content: { parts: [{ text: 'B' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 2 } }),
      ]),
    );
    const events = await collect(new GeminiProvider({ fetch }).stream(request({ model: 'gemini-2.0-flash' }), { apiKey: 'k' }));
    expect(calls[0]?.url).toContain(':streamGenerateContent?alt=sse');
    expect(events.map((e) => e.type)).toEqual(['text_delta', 'text_delta', 'done']);
  });
});
