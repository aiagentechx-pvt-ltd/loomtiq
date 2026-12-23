import type { IncomingMessage } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  replyWithWriteError,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type WriteErrorReply,
} from '@loomtiq/write';
import { API_VERSION_PREFIX } from './api-prefix';

/**
 * Holds a receipt of 2,000 packages with their lots, weights and attributes. Never lower it: a
 * browser drops the id of a command that is refused as too large, and an earlier send of the same
 * command may have been saved under the higher limit.
 */
export const COMMAND_BODY_LIMIT_BYTES = 2 * 1024 * 1024;

const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i;
/** The type `body-parser` puts on the error for a body over its limit. */
const TOO_LARGE_ERROR_TYPE = 'entity.too.large';

/** Every route that needs no sign-in is outside the versioned prefix. */
function isVersionedRequest(request: IncomingMessage): boolean {
  return request.url?.startsWith(`/${API_VERSION_PREFIX}/`) ?? false;
}

function isVersionedJson(request: IncomingMessage): boolean {
  return (
    isVersionedRequest(request) && JSON_CONTENT_TYPE.test(request.headers['content-type'] ?? '')
  );
}

function isTooLarge(error: unknown): boolean {
  return error instanceof Error && 'type' in error && error.type === TOO_LARGE_ERROR_TYPE;
}

// eslint-disable-next-line no-restricted-syntax -- Express takes a middleware as an error handler only when it has four parameters
function refuseTooLargeCommand(
  error: unknown,
  request: IncomingMessage,
  response: WriteErrorReply,
  next: (error: unknown) => void,
): void {
  if (!isVersionedRequest(request) || !isTooLarge(error)) {
    next(error);
    return;
  }
  replyWithWriteError(
    new WriteError(
      WriteErrorCode.commandTooLarge,
      writeErrorMessage(WriteErrorCode.commandTooLarge),
    ),
    response,
  );
}

/** `main.ts` and `startHostApiOn` call it. A spec that builds its own host keeps the framework's limit. */
export function applyBodyLimits(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: COMMAND_BODY_LIMIT_BYTES, type: isVersionedJson });
  // Nest adds no JSON parser of its own after the one above, so the others get theirs here.
  app.useBodyParser('json');
  app.use(refuseTooLargeCommand);
}
