import { randomBytes } from 'node:crypto';
import {
  createAzureStorage,
  createS3Storage,
  LocalObjectStorage,
  type ObjectPresigner,
  type ObjectStorage,
} from '@loomtiq/files';
import { FILE_UPLOAD_MAX_BYTES } from '@loomtiq/contracts';
import type { AppEnv } from '../env';
import { DEFAULT_FILE_STORAGE_PATH, type FileStorageSettings } from './storage-settings';

export interface FileStorage {
  storage: ObjectStorage;
  presigner: ObjectPresigner;
  /** Set for the local adapter only. It receives browser uploads on `PUT /files/uploads/:id/content`. */
  local?: LocalObjectStorage;
}

export function localStorage(path: string, signingKey: Uint8Array): FileStorage {
  const local = new LocalObjectStorage({
    root: path,
    signingKey,
    maxUploadBytes: FILE_UPLOAD_MAX_BYTES,
  });
  return { storage: local, presigner: local, local };
}

/**
 * The backend `FILE_STORAGE` names (`loadEnv` has already refused a backend with missing
 * settings). The in-memory adapter is never chosen here; tests inject it.
 */
export function storageFromSettings(settings: FileStorageSettings): FileStorage {
  switch (settings.kind) {
    case 'local':
      return localStorage(settings.path, settings.signingKey);
    case 's3': {
      const s3 = createS3Storage({
        bucket: settings.bucket,
        region: settings.region,
        credentials: {
          accessKeyId: settings.accessKeyId,
          secretAccessKey: settings.secretAccessKey,
        },
        ...(settings.endpoint ? { endpoint: settings.endpoint } : {}),
      });
      return { storage: s3, presigner: s3 };
    }
    case 'azure': {
      const azure = createAzureStorage({
        account: settings.account,
        container: settings.container,
        accountKey: settings.accountKey,
        ...(settings.endpoint ? { endpoint: settings.endpoint } : {}),
      });
      return { storage: azure, presigner: azure };
    }
  }
}

export function storageFromEnv(env: AppEnv): FileStorage {
  if (env.fileStorage) {
    return storageFromSettings(env.fileStorage);
  }
  // Only a hand-built `AppEnv` (a test) reaches here: local files, and a key that dies with the process.
  return localStorage(DEFAULT_FILE_STORAGE_PATH, randomBytes(32));
}
