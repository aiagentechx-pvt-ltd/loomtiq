import { createSecureTokenVault } from '../src/device/secure-token-vault';
import type { StoredSession } from '../src/sign-in/ports';

const secureStore = vi.hoisted(() => {
  const items = new Map<string, string>();
  const state = { failNextWrite: false };
  return {
    items,
    failNextWrite: () => {
      state.failNextWrite = true;
    },
    getItem: (key: string) => Promise.resolve(items.get(key) ?? null),
    setItem: (key: string, value: string) => {
      if (state.failNextWrite) {
        state.failNextWrite = false;
        return Promise.reject(new Error('The secure store rejected the write.'));
      }
      items.set(key, value);
      return Promise.resolve();
    },
    deleteItem: (key: string) => {
      items.delete(key);
      return Promise.resolve();
    },
  };
});

vi.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => secureStore.getItem(key),
  setItemAsync: (key: string, value: string) => secureStore.setItem(key, value),
  deleteItemAsync: (key: string) => secureStore.deleteItem(key),
}));

describe('secure token vault', () => {
  const previous: StoredSession = {
    accessToken: 'access-old',
    refreshToken: 'refresh-old',
    accessExpiresAt: '2026-12-17T00:10:00.000Z',
  };
  const next: StoredSession = {
    accessToken: 'access-new',
    refreshToken: 'refresh-new',
    accessExpiresAt: '2026-12-17T00:20:00.000Z',
  };

  it('F05a TC8 the vault stores the session as one value, so a failed write leaves the previous session intact', async () => {
    secureStore.items.clear();
    const vault = createSecureTokenVault();

    await vault.write(previous);

    expect(secureStore.items.size).toBe(1);
    const stored = [...secureStore.items.values()][0];
    expect(JSON.parse(stored ?? '')).toEqual(previous);

    secureStore.failNextWrite();
    await expect(vault.write(next)).rejects.toThrow('The secure store rejected the write.');
    expect(await vault.read()).toEqual(previous);
    expect(secureStore.items.size).toBe(1);
  });
});
