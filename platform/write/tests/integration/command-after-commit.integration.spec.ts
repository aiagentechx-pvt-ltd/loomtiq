import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '../../src';
import {
  body,
  callerOf,
  corporateUser,
  counts,
  database,
  fixtureCommand,
  INNER_KEY,
  okRow,
  OUTER_KEY,
} from './command-fixture';

/** A command that asks for a task after commit and records whether the data was there by then. */
function noticingCommand(seen: string[], options?: { fail?: boolean }) {
  return fixtureCommand({
    handle: async (session) => {
      session.afterCommit?.(async () => {
        seen.push(`after ${session.input.commandId}`);
      });
      if (options?.fail) {
        throw new Error('the command failed');
      }
      return okRow(session);
    },
  });
}

describe('tasks after commit (PUSH-T04c)', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('PUSH-T04c TC1 runs a task once the command has committed', async () => {
    const user = corporateUser(0);
    const seen: string[] = [];
    const commandId = uuidv7();
    const command = noticingCommand(seen);

    await executeCommand(await callerOf(user), command, body(commandId));

    expect(seen).toEqual([`after ${commandId}`]);
    expect(await counts(user)).toEqual({ receipts: 1, audits: 2 });
  });

  it('PUSH-T04c TC1 a failed command runs no task', async () => {
    const user = corporateUser(0);
    const seen: string[] = [];

    await expect(
      executeCommand(await callerOf(user), noticingCommand(seen, { fail: true }), body(uuidv7())),
    ).rejects.toThrow('the command failed');

    expect(seen).toEqual([]);
  });

  it('PUSH-T04c TC1 a replay runs no task again', async () => {
    const user = corporateUser(0);
    const seen: string[] = [];
    const commandId = uuidv7();
    const command = noticingCommand(seen);
    const caller = await callerOf(user);

    await executeCommand(caller, command, body(commandId));
    await executeCommand(caller, command, body(commandId));

    expect(seen).toEqual([`after ${commandId}`]);
  });

  it('PUSH-T04c TC1 a nested command task waits for the outer commit, and a failing task does not fail the command', async () => {
    const user = corporateUser(0);
    const seen: string[] = [];
    const innerId = uuidv7();
    const inner = fixtureCommand({
      name: 'inner',
      permissionKey: INNER_KEY,
      handle: async (session) => {
        session.afterCommit?.(() => Promise.reject(new Error('notice down')));
        session.afterCommit?.(async () => {
          seen.push('inner task');
        });
        return okRow(session);
      },
    });
    const outer = fixtureCommand({
      name: 'outer',
      permissionKey: OUTER_KEY,
      handle: async (session) => {
        await session.executeNested(inner, body(innerId, '7'));
        seen.push('outer handled');
        return okRow(session);
      },
    });

    const written = await executeCommand(
      await callerOf(user, new Set([OUTER_KEY, INNER_KEY])),
      outer,
      body(uuidv7()),
    );

    expect(written.data.quantity).toBe('10');
    expect(seen).toEqual(['outer handled', 'inner task']);
  });
});
