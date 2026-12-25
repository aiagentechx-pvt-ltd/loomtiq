import { z } from 'zod';
import { parseRequest } from './reader';

const pageTokenSchema = z.object({ pageToken: z.uuid('The page token is not valid.') });

/** A page of records in id order ends at an id. The token carries it in a form no caller reads. */
export const pageTokenOf = (lastId: string) => Buffer.from(lastId).toString('base64url');

/** The id the last page ended at. */
export function lastIdOf(token: string | undefined): string | undefined {
  if (token === undefined) {
    return undefined;
  }
  const pageToken = Buffer.from(token, 'base64url').toString();
  return parseRequest(pageTokenSchema, { pageToken }).pageToken;
}
