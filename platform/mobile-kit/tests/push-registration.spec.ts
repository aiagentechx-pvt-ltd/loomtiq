import {
  INSTALL_ID_KEY,
  PERMISSION_ASKED_KEY,
  createPushRegistration,
} from '../src/push/push-registration';
import type { PushPlatform, PushStore } from '../src/push/ports';
import { uuidV7 } from '../src/push/uuid-v7';
import { READ_TIMEOUT_MS } from '../src/api/field-api';

const API = 'https://api.example.test';
const FIRST_TOKEN = 'fcm-token-1';

interface FakeDevice {
  platform: PushPlatform;
  store: PushStore;
  saved: Map<string, string>;
  prompts: () => number;
  changeToken: (token: string) => void;
  tap: (payload: unknown) => void;
}

function fakeDevice(options: {
  granted: boolean;
  tokenFails?: boolean;
  launchTap?: unknown;
}): FakeDevice {
  const saved = new Map<string, string>();
  let prompts = 0;
  let permission = false;
  let tokenListener: (token: string) => void = () => undefined;
  let tapListener: (payload: unknown) => void = () => undefined;
  const platform: PushPlatform = {
    prepare: () => Promise.resolve(),
    permissionGranted: () => Promise.resolve(permission),
    requestPermission: () => {
      prompts += 1;
      permission = options.granted;
      return Promise.resolve(permission);
    },
    deviceToken: () =>
      options.tokenFails
        ? Promise.reject(new Error('Default FirebaseApp is not initialized'))
        : Promise.resolve(FIRST_TOKEN),
    onTokenChange: (listener) => {
      tokenListener = listener;
      return () => undefined;
    },
    onNotificationTap: (listener) => {
      tapListener = listener;
      return () => undefined;
    },
    launchTapData: () => Promise.resolve(options.launchTap ?? null),
  };
  const store: PushStore = {
    read: (key) => Promise.resolve(saved.get(key) ?? null),
    write: (key, value) => {
      saved.set(key, value);
      return Promise.resolve();
    },
  };
  return {
    platform,
    store,
    saved,
    prompts: () => prompts,
    changeToken: (token) => tokenListener(token),
    tap: (payload) => tapListener(payload),
  };
}

interface Call {
  url: string;
  authorization: string;
  body: Record<string, unknown>;
}

function setUp(device: FakeDevice, status = 200) {
  const calls: Call[] = [];
  const problems: string[] = [];
  const screens: (string | undefined)[] = [];
  let counter = 0;
  const fetchImpl: typeof fetch = (url, init) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(url),
      authorization: headers.get('authorization') ?? '',
      body: JSON.parse(String(init?.body)),
    });
    return Promise.resolve(new Response('{}', { status }));
  };
  const push = createPushRegistration({
    platform: device.platform,
    store: device.store,
    apiBaseUrl: API,
    appVersion: '1.2.3',
    accessToken: () => Promise.resolve('access-1'),
    newId: () => uuidV7(new Uint8Array(10).fill((counter += 1)), 1_800_000_000_000),
    openScreen: (screen) => screens.push(screen),
    report: (message) => problems.push(message),
    fetchImpl,
  });
  return { push, calls, problems, screens };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('PUSH-T03 push registration', () => {
  it('PUSH-T03 TC1 with permission granted the token is registered once with the install id', async () => {
    const device = fakeDevice({ granted: true });
    const { push, calls } = setUp(device);

    await push.start();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${API}/v1/access/push-devices`);
    expect(calls[0]?.authorization).toBe('Bearer access-1');
    expect(calls[0]?.body).toMatchObject({
      deviceInstallId: device.saved.get(INSTALL_ID_KEY),
      platform: 'android',
      token: FIRST_TOKEN,
      appVersion: '1.2.3',
    });
    expect(calls[0]?.body['commandId']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab]/u);
  });

  it('PUSH-T03 TC1 denied permission registers nothing and does not ask again on the next start', async () => {
    const device = fakeDevice({ granted: false });
    const { push, calls } = setUp(device);

    await push.start();
    await push.start();

    expect(calls).toHaveLength(0);
    expect(device.prompts()).toBe(1);
    expect(device.saved.get(PERMISSION_ASKED_KEY)).toBe('true');
  });

  it('PUSH-T03 TC1 a device that cannot make a token registers nothing and keeps running', async () => {
    const { push, calls, problems } = setUp(fakeDevice({ granted: true, tokenFails: true }));

    await push.start();

    expect(calls).toHaveLength(0);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('Default FirebaseApp is not initialized');
  });

  it('PUSH-T03 TC1 the install id is made once and reused on the next start', async () => {
    const device = fakeDevice({ granted: true });
    const { push, calls } = setUp(device);

    await push.start();
    await push.start();

    expect(calls[1]?.body['deviceInstallId']).toBe(calls[0]?.body['deviceInstallId']);
    expect(calls[1]?.body['commandId']).not.toBe(calls[0]?.body['commandId']);
  });

  it('PUSH-T03 TC2 a token change registers the new token', async () => {
    const device = fakeDevice({ granted: true });
    const { push, calls } = setUp(device);
    await push.start();

    device.changeToken('fcm-token-2');
    await flush();

    expect(calls).toHaveLength(2);
    expect(calls[1]?.body['token']).toBe('fcm-token-2');
  });

  it('PUSH-T03 TC2 sign-out unregisters this device with the signed-in token', async () => {
    const device = fakeDevice({ granted: true });
    const { push, calls } = setUp(device);
    await push.start();

    await push.stop();

    expect(calls[1]?.url).toBe(`${API}/v1/access/push-devices/unregister`);
    expect(calls[1]?.authorization).toBe('Bearer access-1');
    expect(Object.keys(calls[1]?.body ?? {}).sort()).toEqual(['commandId', 'deviceInstallId']);
    expect(calls[1]?.body['deviceInstallId']).toBe(calls[0]?.body['deviceInstallId']);
  });

  it('PUSH-T03 TC2 a refused unregister is reported and does not throw', async () => {
    const { push, problems } = setUp(fakeDevice({ granted: true }), 500);

    await push.stop();

    expect(problems[0]).toContain('status 500');
  });

  it('PUSH-T03 TC3 a tap with a screen opens that screen', async () => {
    const device = fakeDevice({ granted: true });
    const { push, screens } = setUp(device);
    await push.start();

    device.tap({ screen: 'gate-pass' });

    expect(screens).toEqual(['gate-pass']);
  });

  it('PUSH-T03 TC3 a tap with no screen opens none, so the app shows its home', async () => {
    const device = fakeDevice({ granted: true });
    const { push, screens } = setUp(device);
    await push.start();

    device.tap({ other: 1 });

    expect(screens).toEqual([undefined]);
  });

  it('PUSH-T03 TC3 the tap that started the app opens its screen once permission is granted', async () => {
    const device = fakeDevice({ granted: true, launchTap: { screen: 'approvals' } });
    const { push, screens } = setUp(device);

    await push.start();

    expect(screens).toEqual(['approvals']);
  });
});

describe('#901 push registration time limit', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('#901 push registration that is never answered is reported after the read limit, and start still ends', async () => {
    vi.useFakeTimers();
    const device = fakeDevice({ granted: true });
    const problems: string[] = [];
    const push = createPushRegistration({
      platform: device.platform,
      store: device.store,
      apiBaseUrl: API,
      appVersion: '1.2.3',
      accessToken: () => Promise.resolve('access-1'),
      newId: () => uuidV7(new Uint8Array(10).fill(1), 1_800_000_000_000),
      openScreen: () => undefined,
      report: (message) => problems.push(message),
      fetchImpl: () => new Promise<Response>(() => undefined),
    });

    const started = push.start();
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1);
    expect(problems).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await started;

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('Push token not registered');
  });
});

describe('PUSH-T03 UUIDv7', () => {
  it('PUSH-T03 TC1 carries the version, the variant and the clock', () => {
    const id = uuidV7(new Uint8Array(10).fill(255), 1_800_000_000_000);

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    expect(Number.parseInt(id.replace('-', '').slice(0, 12), 16)).toBe(1_800_000_000_000);
  });
});
