import {
  completeUpload,
  InMemoryObjectStorage,
  parseObjectKey,
  requestUpload,
  type FilesDeps,
} from '@loomtiq/files';
import type { SeededUser } from '@loomtiq/testing';
import { callerWith } from './command-fixture';

const storage = new InMemoryObjectStorage();
const PHOTO = 'image/png';
const PHOTO_SIZE = 4;
const OBJECT_URL_PREFIX = 'memory://objects/';

function filesDeps(): FilesDeps {
  return {
    storage,
    presigner: storage,
    scanHook: { scan: () => Promise.resolve({ verdict: 'clean' }) },
    policy: { allowedContentTypes: [PHOTO], maxSizeBytes: 1024, urlExpirySeconds: 600 },
  };
}

/** The client's three steps: ask for a URL, send the bytes, complete. A mismatched size is rejected. */
export async function uploadPhoto(
  user: SeededUser,
  options: { finish?: boolean; sentBytes?: number } = {},
): Promise<string> {
  const { finish = true, sentBytes = PHOTO_SIZE } = options;
  const caller = await callerWith(user);
  const ticket = await requestUpload(caller, filesDeps(), {
    name: 'dock.png',
    contentType: PHOTO,
    size: PHOTO_SIZE,
  });
  if (!finish) {
    return ticket.data.uploadId;
  }
  const key = ticket.data.url.slice(OBJECT_URL_PREFIX.length).split('?')[0] ?? '';
  await storage.put(parseObjectKey(key, user.tenantId), new Uint8Array(sentBytes), {
    contentType: PHOTO,
  });
  const completing = completeUpload(caller, filesDeps(), ticket.data.uploadId);
  if (sentBytes === PHOTO_SIZE) {
    await completing;
  } else {
    await expect(completing).rejects.toMatchObject({ code: 'WRITE-001' });
  }
  return ticket.data.uploadId;
}
