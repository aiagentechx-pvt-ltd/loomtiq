import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { z } from 'zod';
import { insertReceipt } from '../../infra/receipt-repository';
import {
  WriteErrorCode,
  executeCommand,
  executeWrite,
  payloadHash,
  type VersionedRecord,
  type WriteCommand,
} from '../../src';
import {
  FIXTURE_KEY,
  INNER_KEY,
  OUTER_KEY,
  body,
  callerOf,
  corporateUser,
  counts,
  database,
  fixtureCommand,
  okRow,
} from './command-fixture';

const RETRYABLE_CONFLICT = { code: WriteErrorCode.retryableConflict, status: 409 };

beforeEach(async () => {
  await database.reset();
});

/** Resolves for both writes once each of them holds its first lock. */
function meetingOfTwo(): () => Promise<void> {
  let arrived = 0;
  let release = (): void => undefined;
  const bothArrived = new Promise<void>((resolve) => {
    release = resolve;
  });
  return async () => {
    arrived += 1;
    if (arrived === 2) {
      release();
    }
    await bothArrived;
  };
}

/** Runs two nested commands, whose receipt keys are the locks, and meets the other command between. */
function lockingCommand(lockIds: readonly [string, string], meet: () => Promise<void>) {
  const inner = fixtureCommand({ name: 'inner', permissionKey: INNER_KEY });
  return fixtureCommand({
    name: 'outer',
    permissionKey: OUTER_KEY,
    handle: async (session) => {
      const [firstId, secondId] = lockIds;
      await session.executeNested(inner, body(firstId));
      await meet();
      await session.executeNested(inner, body(secondId));
      return okRow(session);
    },
  });
}

const createSchema = z.object({ code: z.string() });

/** A create that takes the same kind of locks, for the path that keeps no receipt of its own. */
function lockingCreate(
  lockIds: readonly [string, string],
  meet: () => Promise<void>,
): WriteCommand<z.infer<typeof createSchema>, VersionedRecord> {
  async function lock(tx: AppDatabase, commandId: string): Promise<void> {
    await insertReceipt(tx, {
      tenantId: corporateUser(0).tenantId,
      commandId,
      commandType: 'write.lock',
      payloadHash: payloadHash(commandId),
      result: {},
    });
  }
  return {
    module: 'write',
    entity: 'fixture_document',
    permission: { kind: 'catalogue', key: FIXTURE_KEY },
    schema: createSchema,
    expectedVersion: () => null,
    load: async () => null,
    write: async ({ tx, stamp }) => {
      const [firstId, secondId] = lockIds;
      await lock(tx, firstId);
      await meet();
      await lock(tx, secondId);
      return { id: uuidv7(), version: 1, updatedAt: stamp.at, updatedBy: stamp.actorId };
    },
    auditedRows: (session, record) => [
      {
        entity: 'fixture_document',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [{ field: 'code', after: session.input.code }],
      },
    ],
    toData: (record) => ({ id: record.id }),
  };
}

function reasonsOf(outcomes: readonly PromiseSettledResult<unknown>[]): unknown[] {
  return outcomes.flatMap((outcome) => (outcome.status === 'rejected' ? [outcome.reason] : []));
}

describe('#420 two writes that deadlock', () => {
  it('#420 TC1 one command commits, the other is a retryable 409, and its retry with the same id succeeds', async () => {
    const user = corporateUser(0);
    const caller = await callerOf(user, new Set([OUTER_KEY, INNER_KEY]));
    const [lockA, lockB] = [uuidv7(), uuidv7()];
    const meet = meetingOfTwo();
    const attempts = [
      { command: lockingCommand([lockA, lockB], meet), sent: body(uuidv7()) },
      { command: lockingCommand([lockB, lockA], meet), sent: body(uuidv7()) },
    ];

    const outcomes = await Promise.allSettled(
      attempts.map(({ command, sent }) => executeCommand(caller, command, sent)),
    );

    const reasons = reasonsOf(outcomes);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatchObject(RETRYABLE_CONFLICT);
    expect(await counts(user)).toEqual({ receipts: 3, audits: 6 });

    const refused = attempts[outcomes.findIndex((outcome) => outcome.status === 'rejected')];
    if (!refused) {
      throw new Error('one of the two commands should be refused');
    }
    const retried = await executeCommand(caller, refused.command, refused.sent);
    expect(retried.data.quantity).toBe('10');
    expect(await counts(user)).toEqual({ receipts: 4, audits: 8 });
  });

  it('#420 TC2 a single-record write that loses a deadlock is a retryable 409', async () => {
    const user = corporateUser(0);
    const caller = await callerOf(user);
    const [lockA, lockB] = [uuidv7(), uuidv7()];
    const meet = meetingOfTwo();

    const outcomes = await Promise.allSettled([
      executeWrite(caller, lockingCreate([lockA, lockB], meet), { code: 'a' }),
      executeWrite(caller, lockingCreate([lockB, lockA], meet), { code: 'b' }),
    ]);

    const reasons = reasonsOf(outcomes);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatchObject(RETRYABLE_CONFLICT);
    expect(await counts(user)).toEqual({ receipts: 2, audits: 2 });
  });
});
