import { connect } from 'node:net';

const CONNECT_TIMEOUT_MS = 3_000;
const WRITE_TIMEOUT_MS = 10_000;

/**
 * - `sent`: this machine handed over every byte and the connection closed without an error. A
 *   printer that closes at once without reading can also end this way.
 * - `failed`: no connection was made, so nothing was written and a resend is safe.
 * - `unknown`: writing had begun, so the label may have been printed.
 */
export type SendOutcome = 'sent' | 'failed' | 'unknown';

export interface WriteTarget {
  host: string;
  port: number;
}

/**
 * Open one connection, write the bytes and close it. It connects to whatever it is given: only the
 * guarded sender may call it, and it stays out of `index.ts`.
 */
export function writeBytes({ host, port }: WriteTarget, bytes: Uint8Array): Promise<SendOutcome> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    let hasWriteBegun = false;
    let deadline = setTimeout(giveUp, CONNECT_TIMEOUT_MS);

    // Several events can follow one another (error, then close). Only the first call counts,
    // because a promise resolves once.
    function settle(outcome: SendOutcome): void {
      clearTimeout(deadline);
      socket.destroy();
      resolve(outcome);
    }

    function giveUp(): void {
      settle(hasWriteBegun ? 'unknown' : 'failed');
    }

    socket.on('connect', () => {
      clearTimeout(deadline);
      // A wall-clock limit, not socket.setTimeout: a printer that keeps replying would reset that.
      deadline = setTimeout(giveUp, WRITE_TIMEOUT_MS);
      // Set before the write, because from here on any byte may have reached the printer.
      hasWriteBegun = true;
      socket.end(bytes);
      // Throws away what the printer sends. Left unread, it would stop the connection closing.
      socket.resume();
    });
    socket.on('error', giveUp);
    socket.on('close', (hadError) => {
      // Flushed bytes alone do not mean `sent`: with the connection open they can still sit in this
      // machine's buffer. A clean close is the most that can be seen from here.
      if (!hadError && socket.writableFinished) settle('sent');
      else giveUp();
    });
  });
}
