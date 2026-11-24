import type { AttachmentFile, ObjectPresigner, ObjectStorage } from '@loomtiq/files';
import { notFound } from './errors';

/** How long a cloud download link lives. The caller is redirected to it at once. */
export const DOWNLOAD_LINK_SECONDS = 60;

export interface DownloadDeps {
  readonly storage: ObjectStorage;
  readonly presigner: ObjectPresigner;
  /** True for the local adapter, which has no URL of its own: the API sends the bytes. */
  readonly local: boolean;
}

export type Delivery =
  | { readonly kind: 'redirect'; readonly url: string }
  | {
      readonly kind: 'bytes';
      readonly body: Uint8Array;
      readonly contentType: string;
      readonly name: string;
    };

/**
 * How to hand a checked file to the browser. Cloud storage gets a short-lived signed link, so the
 * bytes never pass through the API. Local storage is read here and sent by the API, after the
 * caller's access to the ticket has been checked: no download token is needed on that path.
 */
export async function deliver(deps: DownloadDeps, file: AttachmentFile): Promise<Delivery> {
  if (!deps.local) {
    const link = await deps.presigner.presignDownload({
      key: file.key,
      expiresInSeconds: DOWNLOAD_LINK_SECONDS,
      downloadName: file.name,
    });
    return { kind: 'redirect', url: link.url };
  }
  const stored = await deps.storage.get(file.key);
  if (!stored) {
    throw notFound();
  }
  return { kind: 'bytes', body: stored.body, contentType: file.contentType, name: file.name };
}
