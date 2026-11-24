import { classifyStatus, ProviderError } from '../types';
import type { ProviderName } from '../types';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ProviderOptions {
  /** Injected fetch, used by tests. Defaults to the global `fetch`. */
  fetch?: FetchLike;
}

export function resolveFetch(options: ProviderOptions): FetchLike {
  return options.fetch ?? ((input, init) => fetch(input, init));
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

function isAbort(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
}

/** POST JSON and map every failure to a `ProviderError`. Redirects are refused. */
export async function postJson(
  fetchImpl: FetchLike,
  provider: ProviderName,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal | undefined,
): Promise<Response> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      redirect: 'error',
      signal,
    });
  } catch (err) {
    if (isAbort(err)) throw new ProviderError(`${provider} request timed out`, provider, 'timeout');
    throw new ProviderError(`${provider} request failed: ${err instanceof Error ? err.message : 'network error'}`, provider, 'network');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ProviderError(
      `${provider} API ${res.status}: ${text.slice(0, 500)}`,
      provider,
      classifyStatus(res.status),
      res.status,
      parseRetryAfter(res.headers.get('retry-after')),
    );
  }
  return res;
}

export async function readJson(res: Response, provider: ProviderName): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    throw new ProviderError(`${provider} returned a body that is not JSON`, provider, 'server', res.status);
  }
}

/** Yield the `data:` payload of each server sent event. `[DONE]` ends the stream. */
export async function* sseData(res: Response, provider: ProviderName): AsyncGenerator<string> {
  if (!res.body) throw new ProviderError(`${provider} returned no stream body`, provider, 'server', res.status);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch (err) {
        if (isAbort(err)) throw new ProviderError(`${provider} stream timed out`, provider, 'timeout');
        throw new ProviderError(`${provider} stream failed`, provider, 'network');
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let idx: number;
      while ((idx = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx).replace(/^\r?\n\r?\n/, '');
        const data = raw
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).replace(/^ /, ''))
          .join('\n');
        if (data === '[DONE]') return;
        if (data) yield data;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function parseJsonObject(text: string): Record<string, unknown> {
  if (!text) return {};
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}
