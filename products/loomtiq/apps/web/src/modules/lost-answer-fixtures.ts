import { z } from 'zod';
import type { Mock } from 'vitest';

export type FetchStub = Mock<typeof fetch>;

export const unknownWords = 'The result is not known. Press again: sending it again is safe.';
export const signInWords = 'Your sign-in has ended. Sign in again, then try again.';
/** After a lost answer the sign-in page would drop the kept command, so the person is told to check. */
export const signInUnknownWords =
  'Your sign-in has ended, and it is not known whether this was saved. Sign in again and check it before you repeat it.';

/** The gateway gave up waiting: the api may still have saved the command. */
export function busyGateway(): Response {
  return new Response('<html><body>504 Gateway Time-out</body></html>', { status: 504 });
}

export function expiredSignIn(): Response {
  return Response.json({ code: 'AUTH-007', message: 'Session ended.' }, { status: 401 });
}

/** A refusal as the write path sends it: a general message, and the reason at its field. */
export function refusalAt(field: string, message: string): Response {
  return Response.json(
    { code: 'WRITE-001', message: 'The request is not valid.', fields: [{ field, message }] },
    { status: 400 },
  );
}

const sentCommandSchema = z.looseObject({ commandId: z.string() });

/** The command the nth request carried. */
export function bodyOf(fetchImpl: FetchStub, index: number) {
  return sentCommandSchema.parse(JSON.parse(String(fetchImpl.mock.calls[index]?.[1]?.body)));
}
