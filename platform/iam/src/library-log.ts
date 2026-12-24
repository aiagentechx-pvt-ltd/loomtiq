import type { BetterAuthOptions } from 'better-auth';
import { errorKind } from './error-kind.js';

/** Drizzle writes the values of a failed query after its text. */
const QUERY_VALUES = /\nparams: [\s\S]*$/;
/** The library's refusal of an address the request named, with that address as it was sent. */
const REFUSED_ADDRESS = /^(Invalid [\w ]+): (.*)$/s;
const CONTROL_CHARACTERS = /\p{Cc}+/gu;

/** A message of the library without what a request or a query put into it. */
export function withoutValues(message: string): string {
  const [, refusal, address] = REFUSED_ADDRESS.exec(message) ?? [];
  if (refusal !== undefined && address !== undefined) {
    // The origin is what someone needs to correct `IAM_TRUSTED_ORIGINS`; the rest can hold a signed query.
    return `${refusal}: ${URL.parse(address)?.origin ?? 'not an address'}`;
  }
  return message.replace(QUERY_VALUES, '').replace(CONTROL_CHARACTERS, ' ');
}

/**
 * Better Auth's log. What it passes beside a message can be an error with the values of a query, an
 * email address or a token, so only the kind of an error is written.
 */
export const libraryLogger = {
  // At `info` the library repeats a refused address in a sentence that `withoutValues` does not cut.
  level: 'warn',
  log: (level, message: unknown, ...details) => {
    const kinds = details.filter((detail) => detail instanceof Error).map(errorKind);
    // Some routes pass the error itself as the message.
    const text = typeof message === 'string' ? withoutValues(message) : errorKind(message);
    process.stderr.write(`[iam] better-auth ${level}: ${[text, ...kinds].join(' ')}\n`);
  },
} satisfies BetterAuthOptions['logger'];
