import type { WriteError } from './envelope';

/** The part of an HTTP response that answers a refused write. */
export interface WriteErrorReply {
  status(code: number): { json(body: unknown): void };
}

/** Answers a refused write with its status and stable body. */
export function replyWithWriteError(error: WriteError, reply: WriteErrorReply): void {
  reply.status(error.status).json(error.toBody());
}
