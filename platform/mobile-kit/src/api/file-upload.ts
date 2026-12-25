import { z } from 'zod';
import { FieldApiError, FieldApiErrorKind } from './field-api-error';

/** The time for the bytes of one file: a photo on a weak warehouse network takes longer than a command. */
export const UPLOAD_TIMEOUT_MS = 120_000;
/** The code of the refusal of a file above the caller's limit. The kit raises it: the server is not asked. */
export const FILE_TOO_LARGE_CODE = 'file_too_large';

/** The API serves its routes under this version. A ticket's path comes without it. */
export const API_VERSION_PATH = '/v1';
const UPLOADS_PATH = `${API_VERSION_PATH}/files/uploads`;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
/** The server says that this upload has no file. Any other failure leaves it open, a 409 included. */
const NO_SUCH_UPLOAD_STATUSES: ReadonlySet<number | undefined> = new Set([
  HTTP_BAD_REQUEST,
  HTTP_NOT_FOUND,
]);

export interface FieldFile {
  name: string;
  contentType: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface UploadRules<T> {
  /** The largest file the server takes. */
  maxBytes: number;
  /** The shape of a finished upload, with the file's id. */
  schema: z.ZodType<T>;
}

const uploadTicketSchema = z.object({
  uploadId: z.string(),
  url: z.string().min(1),
  method: z.string(),
  headers: z.record(z.string(), z.string()),
});

/** Where and how the bytes of one file are sent, as the server's ticket says. */
export interface BytesRequest extends Omit<z.infer<typeof uploadTicketSchema>, 'uploadId'> {
  bytes: Uint8Array<ArrayBuffer>;
}

interface UploadCalls {
  send: <T>(path: string, body: unknown, schema: z.ZodType<T>) => Promise<T>;
  sendBytes: (request: BytesRequest) => Promise<void>;
}

function refuseTooLarge({ name, bytes }: FieldFile, maxBytes: number): void {
  if (bytes.byteLength > maxBytes) {
    throw new FieldApiError(
      FieldApiErrorKind.refused,
      `The file ${name} has ${bytes.byteLength} bytes, above the limit of ${maxBytes} bytes.`,
      { code: FILE_TOO_LARGE_CODE, field: 'size' },
    );
  }
}

function hasNoSuchUpload(error: unknown): boolean {
  return error instanceof FieldApiError && NO_SUCH_UPLOAD_STATUSES.has(error.status);
}

/**
 * Uploads a file in the three steps of the files routes: a ticket, the bytes, and complete.
 * When an answer was lost, sending the same file object again finishes the upload that was started,
 * so one file has one id. Send a file again only after its last send has ended.
 */
export function createFileUpload({ send, sendBytes }: UploadCalls) {
  const startedUploads = new WeakMap<FieldFile, string>();

  const complete = <T>(uploadId: string, schema: z.ZodType<T>) =>
    send(`${UPLOADS_PATH}/${encodeURIComponent(uploadId)}/complete`, {}, schema);

  const startAndComplete = async <T>(file: FieldFile, schema: z.ZodType<T>): Promise<T> => {
    const { name, contentType, bytes } = file;
    const { uploadId, ...target } = await send(
      UPLOADS_PATH,
      { name, contentType, size: bytes.byteLength },
      uploadTicketSchema,
    );
    // Kept before the bytes go: they can arrive although their answer does not.
    startedUploads.set(file, uploadId);
    await sendBytes({ ...target, bytes });
    return complete(uploadId, schema);
  };

  return async <T>(file: FieldFile, { maxBytes, schema }: UploadRules<T>): Promise<T> => {
    refuseTooLarge(file, maxBytes);
    const startedId = startedUploads.get(file);
    if (startedId === undefined) {
      return startAndComplete(file, schema);
    }
    try {
      return await complete(startedId, schema);
    } catch (error) {
      if (!hasNoSuchUpload(error)) throw error;
      return startAndComplete(file, schema);
    }
  };
}
