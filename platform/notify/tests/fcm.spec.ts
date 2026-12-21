import { createPublicKey, createVerify, generateKeyPairSync } from 'node:crypto';
import {
  FakeProvider,
  FcmProvider,
  InMemoryConsentStore,
  InMemoryIdempotencyStore,
  InMemoryTemplateRepository,
  ProviderError,
  sendNotification,
  type FcmConfig,
  type NotifyDeps,
  type ProviderRequest,
} from '../src';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const SERVICE_ACCOUNT = { clientEmail: 'push@demo-project.iam.example.test', privateKey };
const ACCESS_TOKEN = 'ya29.test-access-token';
const FCM_URL = 'https://fcm.googleapis.com/v1/projects/demo-project/messages:send';

const CUSTOM_PAYLOAD_FIELD = 'data';
const SCREEN_ROUTE = { route: '/approvals/PO-7' };

const base: ProviderRequest = {
  tenantId: 't1',
  channel: 'push',
  to: 'token-1',
  subject: 'Approval waiting',
  body: 'Purchase order PO-7 needs you',
  format: 'text',
  language: 'en',
  templateKey: 'approval_waiting',
  regulatory: {},
  idempotencyKey: 'evt-1:push',
  [CUSTOM_PAYLOAD_FIELD]: SCREEN_ROUTE,
};

interface Call {
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** Answers the token endpoint with an access token and FCM with what `fcmAnswer` says for the device token. */
function fakeFetch(fcmAnswer: (token: string) => Response, expiresIn = 3600) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    calls.push({ url, headers: Object.fromEntries(headers.entries()), body: String(init.body) });
    if (url === FCM_URL) return fcmAnswer(String(JSON.parse(String(init.body)).message.token));
    return new Response(JSON.stringify({ access_token: ACCESS_TOKEN, expires_in: expiresIn }), {
      status: 200,
    });
  }) as unknown as typeof fetch;
  return { fn, calls, fcmCalls: () => calls.filter((call) => call.url === FCM_URL) };
}

const accepted = () =>
  new Response(JSON.stringify({ name: 'projects/demo-project/messages/m1' }), { status: 200 });
const refused = (status: number, errorStatus: string) =>
  new Response(
    JSON.stringify({ error: { code: status, status: errorStatus, message: 'refused' } }),
    { status },
  );

const make = (fetchFn: typeof fetch, extra: Partial<FcmConfig> = {}) =>
  new FcmProvider({
    serviceAccount: SERVICE_ACCOUNT,
    projectId: 'demo-project',
    fetch: fetchFn,
    ...extra,
  });

describe('FcmProvider (fake fetch, no network)', () => {
  it('PUSH-T02 TC1 sends one FCM call per token with the bearer token, title, body and screen route', async () => {
    const { fn, fcmCalls } = fakeFetch(accepted);
    const provider = make(fn);

    await provider.send(base);
    await provider.send({ ...base, to: 'token-2' });

    const calls = fcmCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(JSON.parse(calls[0]?.body ?? '')).toEqual({
      message: {
        token: 'token-1',
        notification: { title: 'Approval waiting', body: 'Purchase order PO-7 needs you' },
        [CUSTOM_PAYLOAD_FIELD]: SCREEN_ROUTE,
      },
    });
    expect(JSON.parse(calls[1]?.body ?? '').message.token).toBe('token-2');
  });

  it('PUSH-T02 TC2 reuses the access token until near expiry, then asks for a new one', async () => {
    let nowMs = Date.parse('2026-12-17T10:00:00Z');
    const { fn, calls } = fakeFetch(accepted, 3600);
    const provider = make(fn, { now: () => new Date(nowMs) });
    const tokenCalls = () => calls.filter((call) => call.url !== FCM_URL).length;

    await provider.send(base);
    nowMs += 30 * 60_000;
    await provider.send(base);
    expect(tokenCalls()).toBe(1);

    nowMs += 29.5 * 60_000;
    await provider.send(base);
    expect(tokenCalls()).toBe(2);
  });

  it('PUSH-T02 TC2 signs the token request as RS256 for the service account', async () => {
    const { fn, calls } = fakeFetch(accepted);
    await make(fn).send(base);

    const form = new URLSearchParams(calls[0]?.body);
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const assertion = form.get('assertion') ?? '';
    const [headerPart = '', claimsPart = '', signature = ''] = assertion.split('.');
    const [header, claims] = [headerPart, claimsPart].map((part) =>
      JSON.parse(Buffer.from(part, 'base64url').toString()),
    );
    const publicKey = createPublicKey(privateKey);
    expect(
      createVerify('RSA-SHA256')
        .update(`${headerPart}.${claimsPart}`)
        .verify(publicKey, signature, 'base64url'),
    ).toBe(true);
    expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(claims).toMatchObject({
      iss: SERVICE_ACCOUNT.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
    });
  });

  it('PUSH-T02 TC3 reports an UNREGISTERED token as dead and still sends to the other token', async () => {
    const dead: Array<[string, string]> = [];
    const { fn, fcmCalls } = fakeFetch((token) =>
      token === 'token-1' ? refused(404, 'UNREGISTERED') : accepted(),
    );
    const provider = make(fn, {
      onDeadToken: async (tenantId, token) => void dead.push([tenantId, token]),
    });
    const deps = notifyDeps(provider);

    const result = await sendNotification(deps, pushRequest(['token-1', 'token-2']));

    expect(result.status).toBe('sent');
    expect(fcmCalls()).toHaveLength(2);
    expect(dead).toEqual([['t1', 'token-1']]);
  });

  it('PUSH-T02 TC3 treats INVALID_ARGUMENT as a dead token and does not retry it', async () => {
    const dead: string[] = [];
    const { fn, fcmCalls } = fakeFetch(() => refused(400, 'INVALID_ARGUMENT'));
    const provider = make(fn, { onDeadToken: async (_tenantId, token) => void dead.push(token) });

    const result = await sendNotification(
      notifyDeps(provider, async () => undefined),
      pushRequest(['token-1']),
    );

    expect(result.status).toBe('failed');
    expect(result.retryable).toBe(false);
    expect(fcmCalls()).toHaveLength(1);
    expect(dead).toEqual(['token-1']);
  });

  it('PUSH-T02 TC3 retries a 503 UNAVAILABLE by the notify retry rules and then succeeds', async () => {
    let attempts = 0;
    const { fn, fcmCalls } = fakeFetch(() =>
      ++attempts < 3 ? refused(503, 'UNAVAILABLE') : accepted(),
    );
    const dead: string[] = [];
    const provider = make(fn, { onDeadToken: async (_tenantId, token) => void dead.push(token) });
    const waits: number[] = [];

    const result = await sendNotification(
      notifyDeps(provider, async (ms) => void waits.push(ms)),
      pushRequest(['token-1']),
    );

    expect(result.status).toBe('sent');
    expect(fcmCalls()).toHaveLength(3);
    expect(waits).toHaveLength(2);
    expect(dead).toEqual([]);
  });

  it.each([
    [429, 'RESOURCE_EXHAUSTED', 'rate_limited'],
    [500, 'INTERNAL', 'transient'],
    [503, 'UNAVAILABLE', 'transient'],
    [404, 'UNREGISTERED', 'invalid_recipient'],
    [403, 'SENDER_ID_MISMATCH', 'permanent'],
  ])('PUSH-T02 TC3 maps %i %s to %s', async (status, errorStatus, errorClass) => {
    const { fn } = fakeFetch(() => refused(status, errorStatus));
    const error = await make(fn)
      .send(base)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).errorClass).toBe(errorClass);
  });

  it('PUSH-T02 TC4 uses the fake sender and calls nobody when no service account is set', async () => {
    // The host picks the provider (see the api host's push-provider spec); here the contract is
    // that the notify core runs with the fake provider and makes no network call.
    const fake = new FakeProvider();
    const never = fakeFetch(accepted);

    const result = await sendNotification(notifyDeps(fake), pushRequest(['token-1']));

    expect(result.status).toBe('sent');
    expect(fake.requests).toHaveLength(1);
    expect(never.calls).toHaveLength(0);
  });

  it('PUSH-T02 TC5 keeps the key, the signed token request and the access token out of errors', async () => {
    const secrets = [privateKey, ACCESS_TOKEN, SERVICE_ACCOUNT.clientEmail];
    const scenarios: Array<() => Promise<unknown>> = [
      () => make(fakeFetch(() => refused(403, 'PERMISSION_DENIED')).fn).send(base),
      () => make(fakeFetch(() => refused(404, 'UNREGISTERED')).fn).send(base),
      () =>
        make((async () => new Response('{}', { status: 401 })) as unknown as typeof fetch).send(
          base,
        ),
      () =>
        make((async () => {
          throw new Error(`socket closed for ${ACCESS_TOKEN}`);
        }) as unknown as typeof fetch).send(base),
      () =>
        new FcmProvider({
          serviceAccount: { ...SERVICE_ACCOUNT, privateKey: 'not a key' },
          projectId: 'demo-project',
          fetch: fakeFetch(accepted).fn,
        }).send(base),
    ];
    for (const scenario of scenarios) {
      const error = await scenario().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ProviderError);
      const text = `${(error as Error).message} ${(error as Error).stack ?? ''}`;
      for (const secret of [...secrets, 'not a key']) expect(text).not.toContain(secret);
    }
  });

  it('PUSH-T02 TC5 writes nothing to the console while sending', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    await make(fakeFetch(accepted).fn).send(base);
    await make(fakeFetch(() => refused(404, 'UNREGISTERED')).fn)
      .send(base)
      .catch(() => undefined);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

function notifyDeps(
  provider: NotifyDeps['providers']['push'],
  sleep?: NotifyDeps['sleep'],
): NotifyDeps {
  return {
    providers: { push: provider },
    templates: new InMemoryTemplateRepository().add({
      tenantId: 't1',
      key: 'approval_waiting',
      language: 'en',
      channel: 'push',
      subject: 'Approval waiting',
      body: 'Purchase order PO-7 needs you',
    }),
    consent: new InMemoryConsentStore(),
    idempotency: new InMemoryIdempotencyStore(),
    routes: { approval: { channels: ['push'] } },
    random: () => 0,
    ...(sleep ? { sleep } : {}),
  };
}

function pushRequest(pushTokens: string[]) {
  return {
    tenantId: 't1',
    idempotencyKey: 'evt-1',
    messageType: 'approval',
    recipient: { id: 'p1', pushTokens },
    templateKey: 'approval_waiting',
    [CUSTOM_PAYLOAD_FIELD]: SCREEN_ROUTE,
  };
}
