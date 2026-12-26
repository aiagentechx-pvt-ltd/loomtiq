import {
  completeUpload,
  InMemoryObjectStorage,
  parseObjectKey,
  requestUpload,
  type FilesDeps,
} from '@loomtiq/files';
import { callerWith, home } from './gate-fixture';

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

/** The guard's three steps: ask for a URL, send the bytes, complete. Gives the attachment id. */
export async function uploadPhoto(): Promise<string> {
  const user = home().user;
  const caller = await callerWith(user);
  const ticket = await requestUpload(caller, filesDeps(), {
    name: 'seal.png',
    contentType: PHOTO,
    size: PHOTO_SIZE,
  });
  const key = ticket.data.url.slice(OBJECT_URL_PREFIX.length).split('?')[0] ?? '';
  await storage.put(parseObjectKey(key, user.tenantId), new Uint8Array(PHOTO_SIZE), {
    contentType: PHOTO,
  });
  await completeUpload(caller, filesDeps(), ticket.data.uploadId);
  return ticket.data.uploadId;
}
