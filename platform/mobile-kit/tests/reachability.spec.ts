import { PROBE_TIMEOUT_MS, probeApi } from '../src/api/reachability';

const API = 'https://api.example.test';

describe('reachability', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('KIT-FA02 TC6 is online when /health answers 200', async () => {
    const fetchImpl = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(new Response('ok', { status: 200 })),
    );
    vi.useFakeTimers();
    expect(await probeApi(API, fetchImpl)).toBe('online');
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${API}/health`);
    // The timeout is cleared once /health answers, so no timer is left running.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('KIT-FA02 TC6 is offline when /health answers 503', async () => {
    const fetchImpl = () => Promise.resolve(new Response('', { status: 503 }));
    expect(await probeApi(API, fetchImpl)).toBe('offline');
  });

  it('KIT-FA02 TC6 is offline when /health does not answer within the timeout', async () => {
    vi.useFakeTimers();
    const fetchImpl = (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const answer = probeApi(API, fetchImpl);
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
    expect(await answer).toBe('offline');
  });
});
