import { assertSafeEndpointUrl, assertSafeEndpointUrlResolved, SsrfBlockedError } from '../src';
import { ctxFor, FakeProvider, makeWorld, userMessage } from './helpers';

describe('ssrf guard', () => {
  it('accepts a public https endpoint', () => {
    expect(assertSafeEndpointUrl('https://models.example.com/v1').hostname).toBe('models.example.com');
  });

  it.each([
    'http://models.example.com',
    'ftp://models.example.com',
    'not a url',
    'https://user:pass@models.example.com',
    'https://localhost/v1',
    'https://api.localhost',
    'https://printer.local',
    'https://metadata.google.internal/computeMetadata',
    'https://127.0.0.1',
    'https://127.1',
    'https://2130706433',
    'https://0x7f000001',
    'https://10.1.2.3',
    'https://172.16.0.1',
    'https://172.31.255.255',
    'https://192.168.1.1',
    'https://169.254.169.254/latest/meta-data',
    'https://100.64.0.1',
    'https://0.0.0.0',
    'https://[::1]/',
    'https://[fd00::1]/',
    'https://[fe80::1]/',
    'https://[::ffff:7f00:1]/',
  ])('blocks %s', (url) => {
    expect(() => assertSafeEndpointUrl(url)).toThrow(SsrfBlockedError);
  });

  it('allows 172.32.x and public 100.x addresses', () => {
    expect(() => assertSafeEndpointUrl('https://172.32.0.1')).not.toThrow();
    expect(() => assertSafeEndpointUrl('https://100.128.0.1')).not.toThrow();
  });

  it('allows http only when told to, but still blocks private hosts', () => {
    expect(() => assertSafeEndpointUrl('http://models.example.com', { allowHttp: true })).not.toThrow();
    expect(() => assertSafeEndpointUrl('http://127.0.0.1', { allowHttp: true })).toThrow(SsrfBlockedError);
  });

  it('enforces an allow list with exact and wildcard entries', () => {
    const opts = { allowedHosts: ['models.example.com', '*.openai.azure.com'] };
    expect(() => assertSafeEndpointUrl('https://models.example.com', opts)).not.toThrow();
    expect(() => assertSafeEndpointUrl('https://demo.openai.azure.com', opts)).not.toThrow();
    expect(() => assertSafeEndpointUrl('https://evil.example.org', opts)).toThrow(SsrfBlockedError);
    expect(() => assertSafeEndpointUrl('https://openai.azure.com.evil.org', opts)).toThrow(SsrfBlockedError);
  });

  it('blocks a public name that resolves to a private address', async () => {
    const rebind = async () => ['93.184.216.34', '10.0.0.5'];
    await expect(assertSafeEndpointUrlResolved('https://models.example.com', rebind)).rejects.toThrow(SsrfBlockedError);
    await expect(assertSafeEndpointUrlResolved('https://models.example.com', async () => ['93.184.216.34'])).resolves.toBeInstanceOf(URL);
    await expect(assertSafeEndpointUrlResolved('https://models.example.com', async () => [])).rejects.toThrow(SsrfBlockedError);
  });

  it('is applied by the router, which never calls a provider with a blocked endpoint', async () => {
    const p = new FakeProvider('openai-compatible');
    const w = await makeWorld([p]);
    await w.addTenant('t1');
    await w.addCredential('t1', 'c', 'openai-compatible', { endpointUrl: 'https://169.254.169.254/v1' });
    w.config.setRoute('t1', '*', { steps: [{ credentialId: 'c', model: 'local' }] });
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).rejects.toMatchObject({ code: 'AI_ALL_PROVIDERS_FAILED' });
    expect(p.requests).toHaveLength(0);
  });
});
