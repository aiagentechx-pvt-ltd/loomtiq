import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type { PushStore } from '../push/ports';
import { uuidV7 } from '../push/uuid-v7';

const UUID_V7_RANDOM_BYTES = 10;

export function createSecurePushStore(): PushStore {
  return {
    read: (key) => SecureStore.getItemAsync(key),
    write: (key, value) => SecureStore.setItemAsync(key, value),
  };
}

/** A fresh UUIDv7 for a command id or the install id. */
export function newUuidV7(): string {
  return uuidV7(Crypto.getRandomBytes(UUID_V7_RANDOM_BYTES), Date.now());
}
