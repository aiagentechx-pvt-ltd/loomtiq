import {
  createNotifier,
  FakeProvider,
  InMemoryConsentStore,
  InMemoryIdempotencyStore,
  InMemoryTemplateRepository,
  InvalidSendRequestError,
  LoggingProvider,
  ProviderError,
  sendNotification,
  type Channel,
  type NotifyDeps,
  type SendRequest,
} from '../src';

const T = 'demo-textiles';

function setup(overrides: Partial<NotifyDeps> = {}) {
  const email = new FakeProvider();
  const sms = new FakeProvider();
  const whatsapp = new FakeProvider();
  const push = new FakeProvider();
  const templates = new InMemoryTemplateRepository()
    .add({ tenantId: T, key: 'invoice', language: 'en', channel: 'email', subject: 'Invoice {{number}}', body: 'Hello {{name}}, invoice {{number}} is ready.' })
    .add({
      tenantId: T,
      key: 'invoice',
      language: 'en',
      channel: 'sms',
      body: 'Invoice {{number}} ready',
      providerTemplateId: 'REG-123',
      regulatory: { senderId: 'DEMOFM', templateId: 'REG-123' },
    })
    .add({ tenantId: T, key: 'invoice', language: 'en', channel: 'whatsapp', body: 'Invoice {{number}}', providerTemplateId: 'invoice_ready', parameterOrder: ['name', 'number'] })
    .add({ tenantId: T, key: 'invoice', language: 'en', channel: 'push', body: 'Invoice {{number}}' })
    .add({ tenantId: T, key: 'invoice', language: 'fr', channel: 'email', subject: 'Facture {{number}}', body: 'Bonjour {{name}}' });
  const consent = new InMemoryConsentStore();
  const idempotency = new InMemoryIdempotencyStore();
  const deps: NotifyDeps = {
    providers: { email, sms, whatsapp, push },
    templates,
    consent,
    idempotency,
    routes: {
      invoice: { channels: ['whatsapp', 'sms', 'email'] },
      promo: { channels: ['email'], requireOptIn: true },
      legal: { channels: ['email'], overrideOptOut: true },
      alert: { channels: ['push', 'email'] },
    },
    random: () => 0,
    ...overrides,
  };
  return { deps, email, sms, whatsapp, push, consent, templates, idempotency };
}

const request = (over: Partial<SendRequest> = {}): SendRequest => ({
  tenantId: T,
  idempotencyKey: 'evt-1',
  messageType: 'invoice',
  recipient: { id: 'p1', email: 'a@example.test', phone: '+14155550123', pushTokens: ['tok1', 'tok2'], language: 'en' },
  templateKey: 'invoice',
  variables: { name: 'Sam', number: 'INV-1' },
  ...over,
});

describe('routing and fallback', () => {
  it('sends on the first channel in the route and stops', async () => {
    const { deps, whatsapp, sms, email } = setup();
    const result = await sendNotification(deps, request());
    expect(result).toMatchObject({ status: 'sent', channel: 'whatsapp', duplicate: false, retryable: false });
    expect(whatsapp.requests).toHaveLength(1);
    expect(sms.requests).toHaveLength(0);
    expect(email.requests).toHaveLength(0);
  });

  it('falls back on a permanent failure', async () => {
    const { deps, whatsapp, sms } = setup();
    whatsapp.failNext(new ProviderError('rejected', 'permanent'));
    const result = await sendNotification(deps, request());
    expect(result).toMatchObject({ status: 'sent', channel: 'sms' });
    expect(result.attempts.map((a) => [a.channel, a.status])).toEqual([['whatsapp', 'failed'], ['sms', 'sent']]);
    expect(sms.requests).toHaveLength(1);
  });

  it('skips channels with no provider, no address, an invalid phone, or no template', async () => {
    const { deps, email } = setup();
    delete deps.providers.whatsapp;
    const result = await sendNotification(deps, request({ recipient: { id: 'p1', email: 'a@example.test', phone: '0415 555 0123' } }));
    expect(result.channel).toBe('email');
    expect(result.attempts.map((a) => a.reason)).toEqual(['no_provider', 'invalid_address', undefined]);
    expect(email.requests).toHaveLength(1);

    const none = await sendNotification(deps, request({ idempotencyKey: 'k2', templateKey: 'unknown', recipient: { id: 'p2', email: 'a@example.test' } }));
    expect(none).toMatchObject({ status: 'failed', retryable: false });
  });

  it('rejects an unknown message type and a missing key', async () => {
    const { deps } = setup();
    await expect(sendNotification(deps, request({ messageType: 'nope' }))).rejects.toBeInstanceOf(InvalidSendRequestError);
    await expect(sendNotification(deps, request({ idempotencyKey: '' }))).rejects.toBeInstanceOf(InvalidSendRequestError);
  });

  it('tries each push token and succeeds if any is accepted', async () => {
    const { deps, push } = setup();
    push.failNext(new ProviderError('bad token', 'invalid_recipient'));
    const result = await sendNotification(deps, request({ messageType: 'alert' }));
    expect(result).toMatchObject({ status: 'sent', channel: 'push' });
    expect(push.requests.map((r) => r.to)).toEqual(['tok1', 'tok2']);
    expect(new Set(push.requests.map((r) => r.idempotencyKey)).size).toBe(2);
  });
});

describe('templates and regulatory metadata', () => {
  it('passes regulatory data, provider template id and parameters to the provider', async () => {
    const { deps, sms, whatsapp } = setup();
    whatsapp.failNext(new ProviderError('x', 'permanent'));
    await sendNotification(deps, request());
    expect(sms.requests[0]).toMatchObject({
      to: '+14155550123',
      body: 'Invoice INV-1 ready',
      providerTemplateId: 'REG-123',
      regulatory: { senderId: 'DEMOFM', templateId: 'REG-123' },
      idempotencyKey: 'evt-1:sms',
    });
    expect(whatsapp.requests[0]?.templateParameters).toEqual(['Sam', 'INV-1']);
  });

  it('uses the recipient language, then falls back to the default', async () => {
    const { deps, email } = setup({ routes: { invoice: { channels: ['email'] } } });
    await sendNotification(deps, request({ language: 'fr' }));
    expect(email.requests[0]).toMatchObject({ subject: 'Facture INV-1', language: 'fr' });
    await sendNotification(deps, request({ idempotencyKey: 'k2', language: 'de' }));
    expect(email.requests[1]).toMatchObject({ language: 'en' });
  });

  it('tries the base language of a regional tag', async () => {
    const { deps, email } = setup({ routes: { invoice: { channels: ['email'] } } });
    await sendNotification(deps, request({ language: 'fr-CA' }));
    expect(email.requests[0]?.language).toBe('fr');
  });

  it('skips a channel when a variable is missing', async () => {
    const { deps } = setup({ routes: { invoice: { channels: ['email'] } } });
    const result = await sendNotification(deps, request({ variables: { name: 'Sam' } }));
    expect(result.status).toBe('failed');
    expect(result.attempts[0]?.reason).toBe('template_variable_missing:number');
  });

  it('keeps templates apart by tenant', async () => {
    const { deps } = setup({ routes: { invoice: { channels: ['email'] } } });
    const result = await sendNotification(deps, request({ tenantId: 'other-tenant' }));
    expect(result.attempts[0]?.reason).toBe('no_template');
  });

  it('escapes values in html templates only', async () => {
    const { deps, templates, email } = setup({ routes: { invoice: { channels: ['email'] } } });
    templates.add({ tenantId: T, key: 'page', language: 'en', channel: 'email', body: '<p>{{name}}</p>', format: 'html' });
    templates.add({ tenantId: T, key: 'plain', language: 'en', channel: 'email', body: '{{name}}' });
    await sendNotification(deps, request({ templateKey: 'page', variables: { name: '<b>x</b> {{number}}' } }));
    await sendNotification(deps, request({ idempotencyKey: 'k2', templateKey: 'plain', variables: { name: '<b>x</b>' } }));
    expect(email.requests[0]?.body).toBe('<p>&lt;b&gt;x&lt;/b&gt; {{number}}</p>');
    expect(email.requests[1]?.body).toBe('<b>x</b>');
  });
});

describe('consent', () => {
  const record = (channel: Channel, status: 'opted_in' | 'opted_out') => ({ tenantId: T, recipientId: 'p1', channel, status, recordedAt: new Date() });

  it('skips an opted-out channel and uses the next one', async () => {
    const { deps, consent, sms, whatsapp } = setup();
    await consent.set(record('whatsapp', 'opted_out'));
    const result = await sendNotification(deps, request());
    expect(result.channel).toBe('sms');
    expect(whatsapp.requests).toHaveLength(0);
    expect(sms.requests).toHaveLength(1);
  });

  it('suppresses the message when every channel is opted out, and remembers it', async () => {
    const { deps, consent, email } = setup({ routes: { invoice: { channels: ['email'] } } });
    await consent.set(record('email', 'opted_out'));
    const first = await sendNotification(deps, request());
    expect(first).toMatchObject({ status: 'suppressed', retryable: false });
    await consent.set(record('email', 'opted_in'));
    const again = await sendNotification(deps, request());
    expect(again).toMatchObject({ status: 'suppressed', duplicate: true });
    expect(email.requests).toHaveLength(0);
  });

  it('requires an opt-in when the route asks for it', async () => {
    const { deps, consent, email } = setup();
    const unknown = await sendNotification(deps, request({ messageType: 'promo' }));
    expect(unknown.status).toBe('suppressed');
    await consent.set(record('email', 'opted_in'));
    const optedIn = await sendNotification(deps, request({ messageType: 'promo', idempotencyKey: 'k2' }));
    expect(optedIn.status).toBe('sent');
    expect(email.requests).toHaveLength(1);
  });

  it('lets a legally required message override an opt-out', async () => {
    const { deps, consent, email } = setup();
    await consent.set(record('email', 'opted_out'));
    expect((await sendNotification(deps, request({ messageType: 'legal' }))).status).toBe('sent');
    expect(email.requests).toHaveLength(1);
  });

  it('does not apply one tenant consent to another', async () => {
    const { deps, consent, templates, email } = setup({ routes: { invoice: { channels: ['email'] } } });
    await consent.set({ ...record('email', 'opted_out'), tenantId: 'other-tenant' });
    templates.add({ tenantId: 'other-tenant', key: 'invoice', language: 'en', channel: 'email', body: 'hi' });
    expect((await sendNotification(deps, request())).status).toBe('sent');
    expect(email.requests).toHaveLength(1);
  });
});

describe('idempotency', () => {
  it('does not send twice for the same key', async () => {
    const { deps, whatsapp } = setup();
    const notifier = createNotifier(deps);
    const first = await notifier.send(request());
    const second = await notifier.send(request());
    expect(whatsapp.requests).toHaveLength(1);
    expect(second).toMatchObject({ status: 'sent', duplicate: true, providerMessageId: first.providerMessageId });
  });

  it('treats the same key in another tenant as a different message', async () => {
    const { deps, templates, whatsapp } = setup();
    templates.add({ tenantId: 'other', key: 'invoice', language: 'en', channel: 'whatsapp', body: 'hi' });
    await sendNotification(deps, request());
    await sendNotification(deps, request({ tenantId: 'other' }));
    expect(whatsapp.requests).toHaveLength(2);
  });

  it('reports in_progress for a concurrent call and does not send', async () => {
    const { deps, whatsapp } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = whatsapp.send.bind(whatsapp);
    whatsapp.send = async (r) => {
      await gate;
      return original(r);
    };
    const first = sendNotification(deps, request());
    await new Promise((r) => setTimeout(r, 0));
    const concurrent = await sendNotification(deps, request());
    expect(concurrent).toMatchObject({ status: 'in_progress', retryable: true });
    release();
    expect((await first).status).toBe('sent');
    expect(whatsapp.requests).toHaveLength(1);
  });

  it('allows a claim to be retaken after its lease expires', async () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const { deps, idempotency } = setup({ now: () => now, leaseMs: 1000 });
    await idempotency.begin(T, 'evt-1', now, 1000);
    expect((await sendNotification(deps, request())).status).toBe('in_progress');
    now = new Date(now.getTime() + 1001);
    expect((await sendNotification(deps, request())).status).toBe('sent');
  });
});

describe('retries by error class', () => {
  it('retries transient errors with backoff when a sleep is supplied', async () => {
    const sleeps: number[] = [];
    const { deps, whatsapp } = setup({ sleep: async (ms) => void sleeps.push(ms), retry: { baseDelayMs: 100, maxDelayMs: 10_000, maxAttempts: 3 } });
    whatsapp.failNext(new ProviderError('busy', 'transient'), new Error('network reset'));
    const result = await sendNotification(deps, request());
    expect(result).toMatchObject({ status: 'sent', channel: 'whatsapp' });
    expect(result.attempts[0]?.calls).toBe(3);
    expect(sleeps).toEqual([100, 200]);
    expect(new Set(whatsapp.requests.map((r) => r.idempotencyKey))).toEqual(new Set(['evt-1:whatsapp']));
  });

  it('honours a longer retry-after from a rate limit', async () => {
    const sleeps: number[] = [];
    const { deps, whatsapp } = setup({ sleep: async (ms) => void sleeps.push(ms), retry: { baseDelayMs: 100 } });
    whatsapp.failNext(new ProviderError('slow down', 'rate_limited', 5000));
    await sendNotification(deps, request());
    expect(sleeps).toEqual([5000]);
  });

  it('does not retry permanent errors', async () => {
    const sleeps: number[] = [];
    const { deps, whatsapp } = setup({ sleep: async (ms) => void sleeps.push(ms), routes: { invoice: { channels: ['whatsapp'] } } });
    whatsapp.failNext(new ProviderError('no', 'permanent'));
    const result = await sendNotification(deps, request());
    expect(result).toMatchObject({ status: 'failed', retryable: false });
    expect(whatsapp.requests).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it('without a sleep makes one try per channel, reports retryable and frees the key', async () => {
    const { deps, whatsapp } = setup({ routes: { invoice: { channels: ['whatsapp'] } } });
    whatsapp.failNext(new ProviderError('busy', 'transient'));
    const first = await sendNotification(deps, request());
    expect(first).toMatchObject({ status: 'failed', retryable: true, retryAfterMs: 500 });
    const second = await sendNotification(deps, request());
    expect(second).toMatchObject({ status: 'sent', duplicate: false });
    expect(whatsapp.requests).toHaveLength(2);
  });

  it('stores a non-retryable failure so a repeat does not send', async () => {
    const { deps, whatsapp } = setup({ routes: { invoice: { channels: ['whatsapp'] } } });
    whatsapp.failNext(new ProviderError('no', 'permanent'));
    await sendNotification(deps, request());
    const again = await sendNotification(deps, request());
    expect(again).toMatchObject({ status: 'failed', duplicate: true });
    expect(whatsapp.requests).toHaveLength(1);
  });

  it('gives up after maxAttempts and falls back to the next channel', async () => {
    const { deps, whatsapp, sms } = setup({ sleep: async () => undefined, retry: { maxAttempts: 2 } });
    whatsapp.failNext(new ProviderError('a', 'transient'), new ProviderError('b', 'transient'));
    const result = await sendNotification(deps, request());
    expect(result.channel).toBe('sms');
    expect(whatsapp.requests).toHaveLength(2);
    expect(sms.requests).toHaveLength(1);
  });
});

describe('logging provider', () => {
  it('logs a masked address and no message text', async () => {
    const lines: Array<{ message: string; fields: Record<string, unknown> }> = [];
    const { deps } = setup({ providers: { email: new LoggingProvider('email', (message, fields) => lines.push({ message, fields })) }, routes: { invoice: { channels: ['email'] } } });
    const result = await sendNotification(deps, request());
    expect(result.status).toBe('sent');
    expect(JSON.stringify(lines)).not.toContain('a@example.test');
    expect(JSON.stringify(lines)).not.toContain('Sam');
    expect(lines[0]?.fields.to).toBe('a@***st');
  });
});
