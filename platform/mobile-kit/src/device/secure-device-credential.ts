import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';
import type { DeviceCredential, DeviceCredentialStore } from '../sign-in/ports';

const CREDENTIAL_KEY = 'floor.deviceCredential';

const deviceCredentialSchema = z.object({
  deviceId: z.string().min(1),
  secret: z.string().min(1),
});

export function createSecureDeviceCredentialStore(): DeviceCredentialStore {
  return { read: readCredential, write: writeCredential, clear: clearCredential };
}

async function readCredential(): Promise<DeviceCredential | null> {
  const raw = await SecureStore.getItemAsync(CREDENTIAL_KEY);
  if (!raw) {
    return null;
  }
  return parseCredential(raw);
}

/** A corrupt value reads as none. The parse error is dropped: its text can quote the secret. */
function parseCredential(raw: string): DeviceCredential | null {
  try {
    const credential = deviceCredentialSchema.safeParse(JSON.parse(raw));
    if (!credential.success) {
      return null;
    }
    return credential.data;
  } catch {
    return null;
  }
}

async function writeCredential(credential: DeviceCredential): Promise<void> {
  await SecureStore.setItemAsync(CREDENTIAL_KEY, JSON.stringify(credential));
}

async function clearCredential(): Promise<void> {
  await SecureStore.deleteItemAsync(CREDENTIAL_KEY);
}
