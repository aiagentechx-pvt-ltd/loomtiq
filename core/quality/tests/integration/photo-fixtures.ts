import {
  completeUpload,
  InMemoryObjectStorage,
  parseObjectKey,
  requestUpload,
  type FilesDeps,
} from '@loomtiq/files';
import type { SeededUser } from '@loomtiq/testing';
import { clerk } from './capture-fixtures';
import { callerOf } from './request-fixtures';
import { STARTER_GRANTED } from './start-inspection-fixtures';

const OBJECT_URL_PREFIX = 'memory://objects/';
export const PHOTO_TYPE = 'image/png';
export const PHOTO_BYTES = new Uint8Array([1, 2, 3, 4]);

export const photoStorage = new InMemoryObjectStorage();

const filesDeps: FilesDeps = {
  storage: photoStorage,
  presigner: photoStorage,
  scanHook: { scan: () => Promise.resolve({ verdict: 'clean' }) },
  policy: { allowedContentTypes: [PHOTO_TYPE], maxSizeBytes: 1024, urlExpirySeconds: 600 },
};

/** Uploads one photo as the clerk, unless told otherwise. One that is not finished is not available. */
export async function uploadPhoto({
  user = clerk(),
  finish = true,
}: { user?: SeededUser; finish?: boolean } = {}): Promise<string> {
  const caller = await callerOf(user, STARTER_GRANTED);
  const { data: ticket } = await requestUpload(caller, filesDeps, {
    name: 'flaw.png',
    contentType: PHOTO_TYPE,
    size: PHOTO_BYTES.length,
  });
  if (finish) {
    const key = ticket.url.slice(OBJECT_URL_PREFIX.length).split('?')[0] ?? '';
    await photoStorage.put(parseObjectKey(key, user.tenantId), PHOTO_BYTES, {
      contentType: PHOTO_TYPE,
    });
    await completeUpload(caller, filesDeps, ticket.uploadId);
  }
  return ticket.uploadId;
}
