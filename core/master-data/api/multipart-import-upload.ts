import { invalid } from '../application/deps';
import type { ItemImportUpload } from '../application/item-import-parse';

/** Multer's uploaded file. Only the bytes are used. */
export interface UploadedBytes {
  readonly buffer: Buffer;
}

/** The two parts of an upload: `file`, and the JSON text `payload`. */
export function itemImportUpload(
  file: UploadedBytes | undefined,
  payload: string | undefined,
): ItemImportUpload {
  if (!file) {
    throw invalid('file', 'Send the item file as multipart form data, in the part "file".');
  }
  return { payload: jsonOf(payload ?? ''), fileBytes: new Uint8Array(file.buffer) };
}

function jsonOf(payload: string): unknown {
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    throw invalid('payload', 'The part "payload" must be JSON.');
  }
}
