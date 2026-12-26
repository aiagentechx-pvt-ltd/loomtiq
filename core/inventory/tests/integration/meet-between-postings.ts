import { eq } from 'drizzle-orm';
import { asUser, type TestDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import { balance } from '../../infra/schema';
import { holdMovementOf } from './held-movement';
import { branchId, callerOf, clerk } from './inventory-fixtures';
import { stillPending } from './still-pending';

const WAIT_MS = 250;
const LOCKED_WITHIN = { timeout: 10_000, interval: 25 };

/** Resolves once another transaction holds the balance of the key; fails when none takes it. */
function untilBalanceIsLocked(database: TestDatabase, stockKeyId: string) {
  return vi.waitFor(async () => {
    const free = await asUser(database, clerk(), (tx) =>
      tx
        .select({ stockKeyId: balance.stockKeyId })
        .from(balance)
        .where(eq(balance.stockKeyId, stockKeyId))
        .for('update', { skipLocked: true }),
    );
    expect(free).toEqual([]);
  }, LOCKED_WITHIN);
}

/**
 * Stops the command at its posting `at.commandId`, which has locked the balance of `at.stockKeyId`
 * by then, starts the other command, gives it `WAIT_MS` to reach a lock, then lets both go on.
 */
export async function meetBetweenPostings(
  database: TestDatabase,
  at: { commandId: string; stockKeyId: string },
  attempts: { command: () => Promise<unknown>; other: () => Promise<unknown> },
) {
  const held = await holdMovementOf(database, at.commandId);
  try {
    const command = attempts.command();
    await untilBalanceIsLocked(database, at.stockKeyId);
    const other = attempts.other();
    expect(await stillPending(other, WAIT_MS)).toBe(true);
    await held.release();
    const [commandOutcome, otherOutcome] = await Promise.allSettled([command, other]);
    return { commandOutcome, otherOutcome };
  } finally {
    await held.release();
  }
}

type PeerCommand = CommandDefinition<{ commandId: string }, { commandId: string }>;

export type PeerSession = Parameters<PeerCommand['handle']>[0];

/** Runs several postings in one transaction, as a command of another module does through the host. */
export async function runTogether(
  commandId: string,
  post: (session: PeerSession) => Promise<void>,
  granted?: ReadonlySet<string>,
) {
  const schema = z.object({ commandId: z.uuid() });
  const command: PeerCommand = {
    module: 'peer',
    name: 'post_twice',
    permission: { kind: 'authenticated' },
    schema,
    commandId: (input) => input.commandId,
    resultSchema: schema,
    handle: async (session) => {
      await post(session);
      const fields = [{ field: 'state', after: 'posted' }];
      return {
        result: { commandId },
        auditedRows: [
          { entity: 'peer', entityId: commandId, action: 'insert', branchId: branchId(), fields },
        ],
      };
    },
  };
  return executeCommand(await callerOf(clerk(), granted), command, { commandId });
}
