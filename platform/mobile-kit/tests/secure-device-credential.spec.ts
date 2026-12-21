import { createSecureDeviceCredentialStore } from '../src/device/secure-device-credential';
import type { DeviceCredential } from '../src/sign-in/ports';

const secureStore = vi.hoisted(() => ({ items: new Map<string, string>() }));

vi.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => Promise.resolve(secureStore.items.get(key) ?? null),
  setItemAsync: (key: string, value: string) => {
    secureStore.items.set(key, value);
    return Promise.resolve();
  },
  deleteItemAsync: (key: string) => {
    secureStore.items.delete(key);
    return Promise.resolve();
  },
}));

const STORE_KEY = 'floor.deviceCredential';
const credential: DeviceCredential = { deviceId: 'device-17', secret: 'secret-value-abc' };

describe('secure device credential store', () => {
  beforeEach(() => {
    secureStore.items.clear();
  });

  it('KIT-01 TC1 a written credential is read back under the one floor key', async () => {
    const store = createSecureDeviceCredentialStore();

    await store.write(credential);

    expect(await store.read()).toEqual(credential);
    expect([...secureStore.items.keys()]).toEqual([STORE_KEY]);
  });

  it.each([
    ['empty', ''],
    ['not JSON', 'not-json'],
    ['missing the secret', JSON.stringify({ deviceId: 'device-17' })],
    ['an empty secret', JSON.stringify({ deviceId: 'device-17', secret: '' })],
  ])('KIT-01 TC2 a %s value reads as none', async (_name, raw) => {
    secureStore.items.set(STORE_KEY, raw);

    expect(await createSecureDeviceCredentialStore().read()).toBeNull();
  });

  it('KIT-01 TC3 after clear the credential reads as none', async () => {
    const store = createSecureDeviceCredentialStore();
    await store.write(credential);

    await store.clear();

    expect(await store.read()).toBeNull();
  });

  it('KIT-01 TC4 reading never logs the credential and a failed read does not quote it', async () => {
    const logged: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      }),
    );
    const store = createSecureDeviceCredentialStore();
    await store.write(credential);
    await store.read();
    secureStore.items.set(STORE_KEY, `{"deviceId":"device-17","secret":${credential.secret}`);

    const corrupt = await store.read();

    spies.forEach((spy) => spy.mockRestore());
    expect(corrupt).toBeNull();
    expect(logged.join('\n')).not.toContain(credential.secret);
  });
});
