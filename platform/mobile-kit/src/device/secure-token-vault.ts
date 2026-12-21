import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';
import type { StoredSession, TokenVault } from '../sign-in/ports';

/** One key, so a failed write leaves the previous session in place. */
const SESSION_KEY = 'sign-in.session';

const storedSessionSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  accessExpiresAt: z.string().min(1),
});

export function createSecureTokenVault(): TokenVault {
  return { read: readSession, write: writeSession, clear: clearSession };
}

async function readSession(): Promise<StoredSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) {
    return null;
  }
  return parseSession(raw);
}

function parseSession(raw: string): StoredSession | null {
  try {
    const session = storedSessionSchema.safeParse(JSON.parse(raw));
    if (!session.success) {
      return null;
    }
    return session.data;
  } catch {
    return null;
  }
}

async function writeSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

async function clearSession(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
