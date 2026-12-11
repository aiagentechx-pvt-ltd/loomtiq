import { invalid } from '../application/errors';

/** Multer's uploaded file shape; only the bytes are used. */
export interface UploadedBytes {
  readonly buffer: Buffer;
}

interface UploadMessages {
  readonly fileRequired: string;
  readonly payloadRequired: string;
  readonly payloadMustBeJson: string;
}

export const packingListUploadMessages: UploadMessages = {
  fileRequired: 'A packing list file is required.',
  payloadRequired: 'The packing list request payload is required.',
  payloadMustBeJson: 'The packing list request payload must be JSON.',
};

export const orderImportUploadMessages: UploadMessages = {
  fileRequired: 'A purchase order import file is required.',
  payloadRequired: 'The purchase order import request payload is required.',
  payloadMustBeJson: 'The purchase order import request payload must be JSON.',
};

/** Validate multipart `file` + JSON `payload` for packing-list and order-import uploads. */
export function multipartImportUpload(
  file: UploadedBytes | undefined,
  payload: string | undefined,
  messages: UploadMessages,
): { payload: unknown; fileBytes: Uint8Array } {
  if (file === undefined) {
    throw invalid('file', messages.fileRequired);
  }
  if (payload === undefined || payload === '') {
    throw invalid('payload', messages.payloadRequired);
  }
  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(payload) as unknown;
  } catch {
    throw invalid('payload', messages.payloadMustBeJson);
  }
  return { payload: parsedPayload, fileBytes: new Uint8Array(file.buffer) };
}
