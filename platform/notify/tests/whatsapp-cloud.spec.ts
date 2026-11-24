import { ProviderError, WhatsAppCloudProvider, type ProviderRequest } from '../src';

const base: ProviderRequest = {
  tenantId: 't1',
  channel: 'whatsapp',
  to: '+14155550123',
  body: 'Hello',
  format: 'text',
  language: 'en',
  templateKey: 'k',
  regulatory: {},
  idempotencyKey: 'x:whatsapp',
};

function fakeFetch(response: Response | Error) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (response instanceof Error) throw response;
    return response;
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const make = (f: typeof fetch) => new WhatsAppCloudProvider({ accessToken: 'test-token', phoneNumberId: '555', fetch: f });

describe('WhatsAppCloudProvider (fake fetch, no network)', () => {
  it('sends a template message with positional parameters', async () => {
    const { fn, calls } = fakeFetch(new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 }));
    const result = await make(fn).send({ ...base, providerTemplateId: 'invoice_ready', templateParameters: ['Sam', 'INV-1'] });
    expect(result).toEqual({ providerMessageId: 'wamid.1' });
    expect(calls[0]?.url).toBe('https://graph.facebook.com/v20.0/555/messages');
    const body = JSON.parse(String(calls[0]?.init.body));
    expect(body).toMatchObject({ to: '14155550123', type: 'template', template: { name: 'invoice_ready', language: { code: 'en' } } });
    expect(body.template.components[0].parameters).toEqual([
      { type: 'text', text: 'Sam' },
      { type: 'text', text: 'INV-1' },
    ]);
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe('Bearer test-token');
  });

  it('sends free text when there is no template id', async () => {
    const { fn, calls } = fakeFetch(new Response('{}', { status: 200 }));
    await make(fn).send(base);
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ type: 'text', text: { body: 'Hello' } });
  });

  it.each([
    [429, 'rate_limited'],
    [503, 'transient'],
    [400, 'permanent'],
    [401, 'permanent'],
  ])('classifies status %i as %s', async (status, errorClass) => {
    const { fn } = fakeFetch(new Response('{}', { status, headers: { 'retry-after': '7' } }));
    const error = await make(fn).send(base).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).errorClass).toBe(errorClass);
    if (status === 429) expect((error as ProviderError).retryAfterMs).toBe(7000);
  });

  it('treats a network failure as transient and never leaks the token', async () => {
    const { fn } = fakeFetch(new Error('socket hang up test-token'));
    const error = (await make(fn).send(base).catch((e: unknown) => e)) as ProviderError;
    expect(error.errorClass).toBe('transient');
    expect(error.message).not.toContain('test-token');
  });
});
