import { z } from 'zod';
import { readSessionSetting, uuidv7 } from '@loomtiq/db';
import { countingDatabase, countingResolver } from '@loomtiq/testing';
import {
  executeCommand,
  executeWrite,
  WriteErrorCode,
  type VersionedRecord,
  type WriteCommand,
} from '../../src';
import {
  body,
  callerOf,
  corporateUser,
  counts,
  database,
  fixtureCommand,
  FIXTURE_KEY,
  gatedHandle,
  INNER_KEY,
  internalPermission,
  okRow,
  OUTER_KEY,
  poolOfOne,
  waitForReceipt,
} from './command-fixture';

const BOTH = new Set([OUTER_KEY, INNER_KEY]);
const POOL_OF_ONE_LIMIT_MS = 5_000;

const versionBody = z.object({ version: z.number().int() });
type VersionBody = z.infer<typeof versionBody>;

function versionedWrite(
  storedVersion: number,
  permission: WriteCommand<VersionBody, VersionedRecord>['permission'] = {
    kind: 'catalogue',
    key: FIXTURE_KEY,
  },
): WriteCommand<VersionBody, VersionedRecord> {
  const record: VersionedRecord = {
    id: uuidv7(),
    version: storedVersion,
    updatedAt: new Date(),
    updatedBy: 'user_a',
  };
  return {
    module: 'write',
    entity: 'fixture_record',
    permission,
    schema: versionBody,
    expectedVersion: (input) => input.version,
    load: async () => record,
    write: async (session) => ({
      ...record,
      version: session.stamp.version,
      updatedAt: session.stamp.at,
    }),
    auditedRows: (_session, written) => [
      {
        entity: 'fixture_record',
        entityId: written.id,
        action: 'update',
        branchId: null,
        fields: [{ field: 'quantity', after: '1' }],
      },
    ],
    toData: (written) => ({ id: written.id, version: written.version }),
  };
}

function nestingPair(
  seen: { outer: string[]; inner: string[] },
  permission?: typeof internalPermission,
) {
  const inner = fixtureCommand({
    name: 'inner',
    permissionKey: INNER_KEY,
    permission,
    handle: async (session) => {
      seen.inner.push(...session.scope.branchIds);
      return okRow(session);
    },
  });
  const outer = fixtureCommand({
    name: 'outer',
    permissionKey: OUTER_KEY,
    permission,
    handle: async (session) => {
      seen.outer.push(...session.scope.branchIds);
      await session.executeNested(inner, body(session.input.note, '7'));
      return okRow(session);
    },
  });
  return outer;
}

describe('PERF-T03 the write path resolves the scope at most once', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('PERF-T03 TC1 a command resolves its scope once, even when the caller holds one', async () => {
    const counted = countingResolver(database.resolver);
    const caller = { ...(await callerOf(corporateUser(0))), resolver: counted.resolver };
    await executeCommand(caller, fixtureCommand(), body(uuidv7()));
    expect(counted.calls()).toBe(1);
  });

  it('PERF-T03 TC2 a command with no scope resolves once, before its transaction opens', async () => {
    const counted = countingResolver(database.resolver);
    const caller = {
      ...(await callerOf(corporateUser(0))),
      resolver: counted.resolver,
      scope: null,
    };
    const callsInHandler: number[] = [];
    const command = fixtureCommand({
      permission: internalPermission,
      handle: async (session) => {
        callsInHandler.push(counted.calls());
        return okRow(session);
      },
    });
    await executeCommand(caller, command, body(uuidv7()));
    expect(callsInHandler).toEqual([1]);
    expect(counted.calls()).toBe(1);
  });

  it('PERF-T03 TC3 two nested commands add no resolve and see the same branch ids', async () => {
    const counted = countingResolver(database.resolver);
    const caller = {
      ...(await callerOf(corporateUser(0), BOTH)),
      resolver: counted.resolver,
    };
    const seen = { outer: [] as string[], inner: [] as string[] };
    const outer = nestingPair(seen);
    await executeCommand(caller, outer, { ...body(uuidv7()), note: uuidv7() });
    expect(counted.calls()).toBe(1);
    expect(seen.inner).toEqual(seen.outer);
    expect(seen.outer.length).toBeGreaterThan(0);
  });

  it('PERF-T03 TC4 a receipt recovered after a lost race adds no resolve beyond one per command run', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const counted = countingResolver(database.resolver);
    const caller = { ...(await callerOf(user)), resolver: counted.resolver };
    const command = gatedHandle(async () => {
      await waitForReceipt(user, commandId);
      throw new Error('second failed after first');
    });
    const [left, right] = await Promise.all([
      executeCommand(caller, command, body(commandId)),
      executeCommand(caller, command, body(commandId)),
    ]);
    expect(left).toEqual(right);
    expect(await counts(user)).toEqual({ receipts: 1, audits: 2 });
    // Two concurrent runs resolve once each; the recovery read reuses the scope of the run that failed.
    expect(counted.calls()).toBe(2);
  });

  it('PERF-T03 TC5 an executeWrite resolves once per run, and a stale version still conflicts', async () => {
    const counted = countingResolver(database.resolver);
    const caller = { ...(await callerOf(corporateUser(0))), resolver: counted.resolver };
    const written = await executeWrite(caller, versionedWrite(1), { version: 1 });
    expect(written.data).toEqual({ id: expect.any(String), version: 2 });
    expect(counted.calls()).toBe(1);
    await expect(executeWrite(caller, versionedWrite(2), { version: 1 })).rejects.toMatchObject({
      code: WriteErrorCode.conflict,
    });
    expect(counted.calls()).toBe(2);
  });

  it('PERF-T03 TC6 a write completes on a pool of one connection', async () => {
    const pool = poolOfOne();
    try {
      const caller = pool.caller(corporateUser(0));
      const started = Date.now();
      await executeCommand(
        caller,
        fixtureCommand({ permission: internalPermission }),
        body(uuidv7()),
      );
      const outer = nestingPair({ outer: [], inner: [] }, internalPermission);
      await executeCommand(caller, outer, { ...body(uuidv7()), note: uuidv7() });
      await executeWrite(caller, versionedWrite(1, internalPermission), { version: 1 });
      expect(Date.now() - started).toBeLessThan(POOL_OF_ONE_LIMIT_MS);
    } finally {
      await pool.end();
    }
  });

  it('PERF-T03 TC7 the audit rows of one command cost the same number of statements whatever the row count', async () => {
    const counting = countingDatabase(database.appUrl, 2);
    try {
      const user = corporateUser(0);
      const caller = { ...(await callerOf(user)), db: counting.db };
      const statementsFor = async (rowCount: number): Promise<number> => {
        const command = fixtureCommand({
          handle: async (session) => ({
            ...okRow(session),
            auditedRows: Array.from({ length: rowCount }, () => ({
              entity: 'fixture_document',
              entityId: uuidv7(),
              action: 'insert' as const,
              branchId: null,
              fields: [{ field: 'quantity', after: session.input.quantity }],
            })),
          }),
        });
        counting.reset();
        await executeCommand(caller, command, body(uuidv7()));
        return counting.statements();
      };
      const one = await statementsFor(1);
      const fifty = await statementsFor(50);
      expect(fifty).toBe(one);
      expect((await counts(user)).audits).toBe(51 * 2);
    } finally {
      await counting.end();
    }
  });

  it('PERF-T03 TC8 a branch outside the caller scope stays invisible inside the write', async () => {
    const tenant = database.fixture.tenants[0];
    const branchUser = tenant?.users.branch[0];
    if (!tenant || !branchUser) {
      throw new Error('fixture needs a branch user');
    }
    const caller = await callerOf(branchUser);
    const visible: string[][] = [];
    const command = fixtureCommand({
      handle: async (session) => {
        const setting = await readSessionSetting(session.tx, 'app.branch_ids');
        visible.push((setting ?? '').split(',').filter((id) => id !== ''));
        return okRow(session);
      },
    });
    await executeCommand(caller, command, body(uuidv7()));
    expect(visible).toEqual([[...(caller.scope?.branchIds ?? [])]]);
    expect(tenant.branches.length).toBeGreaterThan(visible[0]?.length ?? 0);
  });

  it('PERF-T03 TC8 a caller scope wider than its auth is ignored and the write sees the resolved branches', async () => {
    const tenant = database.fixture.tenants[0];
    const branchUser = tenant?.users.branch[0];
    if (!tenant || !branchUser) {
      throw new Error('fixture needs a branch user');
    }
    const narrow = await callerOf(branchUser);
    const wider = (await callerOf(corporateUser(0))).scope;
    const seen: string[][] = [];
    const command = fixtureCommand({
      handle: async (session) => {
        seen.push([...session.scope.branchIds]);
        return okRow(session);
      },
    });
    await executeCommand({ ...narrow, scope: wider }, command, body(uuidv7()));
    expect(seen).toEqual([[...(narrow.scope?.branchIds ?? [])]]);
    expect(wider?.branchIds.length).toBeGreaterThan(seen[0]?.length ?? 0);
  });
});
