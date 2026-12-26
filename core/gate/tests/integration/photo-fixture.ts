import {
  completeUpload,
  InMemoryObjectStorage,
  parseObjectKey,
  requestUpload,
} from '@loomtiq/files';
import { callerWith, home } from './gate-fixture';

const storage = new InMemoryObjectStorage();
const sealPhoto = { name: 'seal.png', contentType: 'image/png', size: 4 };
const files = {
  storage,
  presigner: storage,
  scanHook: { scan: () => Promise.resolve({ verdict: 'clean' as const }) },
  policy: {
    allowedContentTypes: [sealPhoto.contentType],
    maxSizeBytes: sealPhoto.size,
    urlExpirySeconds: 60,
  },
};

/** The guard's three steps: ask for a URL, send the bytes, complete. Gives the attachment id. */
export async function uploadPhoto(): Promise<string> {
  const guard = await callerWith(home().user);
  const { uploadId, url } = (await requestUpload(guard, files, sealPhoto)).data;
  const objectKey = new URL(url).pathname.slice(1);
  await storage.put(
    parseObjectKey(objectKey, home().user.tenantId),
    new Uint8Array(sealPhoto.size),
    { contentType: sealPhoto.contentType },
  );
  await completeUpload(guard, files, uploadId);
  return uploadId;
}
