import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { findReceipt } from '../../infra/receipt-repository';
import { commandReceipt } from '../../infra/schema';
import { auditEntryProbe } from '@loomtiq/testing';
import {
  executeCommand,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
} from '../../src';
import {
  asTenant,
  body,
  callerOf,
  corporateUser,
  counts,
  database,
  fixtureCommand,
  gatedHandle,
  INNER_KEY,
  okRow,
  OUTER_KEY,
  waitForReceipt,
  type FixtureInput,
  type FixtureResult,
} from './command-fixture';

const BOTH = new Set([OUTER_KEY, INNER_KEY]);

function innerCommand(handle?: CommandDefinition<FixtureInput, FixtureResult>['handle']) {
  return fixtureCommand({
    name: 'inner',
    permissionKey: INNER_KEY,
    handle,
  });
}

function nestingOuter(
  inner: ReturnType<typeof innerCommand>,
  options?: {
    afterInner?: (innerResult: FixtureResult) => void | Promise<void>;
    useInnerResult?: boolean;
  },
) {
  return fixtureCommand({
    name: 'outer',
    permissionKey: OUTER_KEY,
    handle: async (session) => {
      const nested = await session.executeNested(inner, body(session.input.note, '7'));
      if (options?.afterInner) {
        await options.afterInner(nested);
      }
      if (options?.useInnerResult) {
        return {
          result: {
            documentId: nested.documentId,
            quantity: nested.quantity,
          },
          auditedRows: [
            {
              entity: 'outer_document',
              entityId: nested.documentId,
              action: 'insert' as const,
              branchId: null,
              fields: [{ field: 'inner_quantity', after: nested.quantity }],
            },
          ],
        };
      }
      return okRow(session);
    },
  });
}

describe('INV-T03d nested commands', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-T03d TC1 both commands commit with two receipts and one shared change set', async () => {
    const user = corporateUser(0);
    const outerId = uuidv7();
    const innerId = uuidv7();
    const inner = innerCommand();
    const outer = nestingOuter(inner);
    const result = await executeCommand(await callerOf(user, BOTH), outer, {
      ...body(outerId),
      note: innerId,
    });
    expect(result.data.quantity).toBe('10');
    expect(await counts(user)).toEqual({ receipts: 2, audits: 4 });
    const receipts = await asTenant(user, (tx) => tx.select().from(commandReceipt));
    expect(receipts.map((row) => row.commandType).sort()).toEqual(['write.inner', 'write.outer']);
    expect(receipts.map((row) => row.commandId).sort()).toEqual([innerId, outerId].sort());
    const audits = await asTenant(user, (tx) => tx.select().from(auditEntryProbe));
    expect(new Set(audits.map((row) => row.changeSetId)).size).toBe(1);
  });

  it('INV-T03d TC2 the outer handler uses the inner result and each handler runs once', async () => {
    const user = corporateUser(0);
    const outerId = uuidv7();
    const innerId = uuidv7();
    const inner = innerCommand();
    const outer = nestingOuter(inner, { useInnerResult: true });
    const result = await executeCommand(await callerOf(user, BOTH), outer, {
      ...body(outerId),
      note: innerId,
    });
    expect(result.data.quantity).toBe('7');
    expect(inner.calls()).toBe(1);
    expect(outer.calls()).toBe(1);
  });

  it('INV-T03d TC3 an inner business error rolls everything back', async () => {
    const user = corporateUser(0);
    const error = new WriteError(
      WriteErrorCode.conflict,
      writeErrorMessage(WriteErrorCode.conflict),
    );
    const inner = innerCommand(async () => {
      throw error;
    });
    const outer = nestingOuter(inner);
    await expect(
      executeCommand(await callerOf(user, BOTH), outer, {
        ...body(uuidv7()),
        note: uuidv7(),
      }),
    ).rejects.toBe(error);
    expect(await counts(user)).toEqual({ receipts: 0, audits: 0 });
  });

  it('INV-T03d TC4 an outer error after a successful inner leaves nothing', async () => {
    const user = corporateUser(0);
    const outerId = uuidv7();
    const innerId = uuidv7();
    const inner = innerCommand();
    const outer = nestingOuter(inner, {
      afterInner: async () => {
        throw new Error('outer failed after inner');
      },
    });
    await expect(
      executeCommand(await callerOf(user, BOTH), outer, { ...body(outerId), note: innerId }),
    ).rejects.toThrow('outer failed after inner');
    expect(await counts(user)).toEqual({ receipts: 0, audits: 0 });
    expect(await asTenant(user, (tx) => findReceipt(tx, innerId))).toBeNull();
  });

  it('INV-T03d TC5 missing inner permission or an invalid inner body stores nothing', async () => {
    const user = corporateUser(0);
    const inner = innerCommand();
    const outer = nestingOuter(inner);
    await expect(
      executeCommand(await callerOf(user, new Set([OUTER_KEY])), outer, {
        ...body(uuidv7()),
        note: uuidv7(),
      }),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
    expect(await counts(user)).toEqual({ receipts: 0, audits: 0 });

    const badInner = fixtureCommand({
      name: 'inner',
      permissionKey: INNER_KEY,
      handle: async (session) => okRow(session),
    });
    const outerBad = fixtureCommand({
      name: 'outer',
      permissionKey: OUTER_KEY,
      handle: async (session) => {
        await session.executeNested(badInner, { commandId: uuidv7(), quantity: '7' });
        return okRow(session);
      },
    });
    await expect(
      executeCommand(await callerOf(user, BOTH), outerBad, body(uuidv7())),
    ).rejects.toMatchObject({ code: WriteErrorCode.invalid });
    expect(await counts(user)).toEqual({ receipts: 0, audits: 0 });
  });

  it('INV-T03d TC6 a failed outer then a successful retry; a third call replays both', async () => {
    const user = corporateUser(0);
    const outerId = uuidv7();
    const innerId = uuidv7();
    let failOuter = true;
    const inner = innerCommand();
    const outer = nestingOuter(inner, {
      afterInner: async () => {
        if (failOuter) {
          throw new Error('outer failed after inner');
        }
      },
    });
    const caller = await callerOf(user, BOTH);
    const payload = { ...body(outerId), note: innerId };
    await expect(executeCommand(caller, outer, payload)).rejects.toThrow(
      'outer failed after inner',
    );
    expect(inner.calls()).toBe(1);
    expect(outer.calls()).toBe(1);
    failOuter = false;
    const first = await executeCommand(caller, outer, payload);
    expect(inner.calls()).toBe(2);
    expect(outer.calls()).toBe(2);
    expect(await counts(user)).toEqual({ receipts: 2, audits: 4 });
    expect(await executeCommand(caller, outer, payload)).toEqual(first);
    expect(inner.calls()).toBe(2);
    expect(outer.calls()).toBe(2);
  });

  it('INV-T03d TC7 a prior standalone inner is replayed inside a new outer', async () => {
    const user = corporateUser(0);
    const outerId = uuidv7();
    const innerId = uuidv7();
    const inner = innerCommand();
    const caller = await callerOf(user, BOTH);
    const standalone = await executeCommand(caller, inner, body(innerId, '7'));
    const beforeInnerCalls = inner.calls();
    const auditsBefore = await asTenant(user, (tx) => tx.select().from(auditEntryProbe));
    const outer = nestingOuter(inner, { useInnerResult: true });
    const nested = await executeCommand(caller, outer, { ...body(outerId), note: innerId });
    expect(nested.data).toEqual(standalone.data);
    expect(inner.calls()).toBe(beforeInnerCalls);
    const auditsAfter = await asTenant(user, (tx) => tx.select().from(auditEntryProbe));
    expect(auditsAfter.length).toBe(auditsBefore.length + 2);
    expect(await counts(user)).toMatchObject({ receipts: 2 });
  });

  it('INV-T03d TC8 a prior inner with other content makes the outer conflict', async () => {
    const user = corporateUser(0);
    const outerId = uuidv7();
    const innerId = uuidv7();
    const inner = innerCommand();
    const caller = await callerOf(user, BOTH);
    await executeCommand(caller, inner, body(innerId, '1'));
    const before = await counts(user);
    const outer = nestingOuter(inner);
    await expect(
      executeCommand(caller, outer, { ...body(outerId), note: innerId }),
    ).rejects.toMatchObject({ code: WriteErrorCode.idempotencyConflict, status: 409 });
    expect(await counts(user)).toEqual(before);
  });

  it('INV-T03d TC9 two tenants keep separate receipts for the same two command ids', async () => {
    const a = corporateUser(0);
    const b = corporateUser(1);
    const outerId = uuidv7();
    const innerId = uuidv7();
    const run = async (user: ReturnType<typeof corporateUser>) => {
      const inner = innerCommand();
      const outer = nestingOuter(inner);
      await executeCommand(await callerOf(user, BOTH), outer, {
        ...body(outerId),
        note: innerId,
      });
      return asTenant(user, (tx) => tx.select().from(commandReceipt));
    };
    const receiptsA = await run(a);
    const receiptsB = await run(b);
    expect(receiptsA).toHaveLength(2);
    expect(receiptsB).toHaveLength(2);
    expect(receiptsA.every((row) => row.tenantId === a.tenantId)).toBe(true);
    expect(receiptsB.every((row) => row.tenantId === b.tenantId)).toBe(true);
  });

  function writeErrorAfterPeerReceipt(user: ReturnType<typeof corporateUser>, commandId: string) {
    return gatedHandle(async () => {
      await waitForReceipt(user, commandId);
      throw new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
    });
  }

  it('INV-T03d TC12 a concurrent WriteError still recovers the first result', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const caller = await callerOf(user);
    const command = writeErrorAfterPeerReceipt(user, commandId);
    const [left, right] = await Promise.all([
      executeCommand(caller, command, body(commandId)),
      executeCommand(caller, command, body(commandId)),
    ]);
    expect(left).toEqual(right);
    expect(await counts(user)).toEqual({ receipts: 1, audits: 2 });
  });

  it('INV-T03d TC13 concurrent conflict stays conflict; AUTH-005 never recovers a result', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const caller = await callerOf(user);
    const racing = writeErrorAfterPeerReceipt(user, commandId);
    // Either call may commit first; exactly one wins and the other conflicts.
    const settled = await Promise.allSettled([
      executeCommand(caller, racing, body(commandId, '10')),
      executeCommand(caller, racing, body(commandId, '11')),
    ]);
    expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const conflicted = settled.filter((result) => result.status === 'rejected');
    expect(conflicted).toHaveLength(1);
    expect(conflicted[0]?.reason).toMatchObject({ code: WriteErrorCode.idempotencyConflict });

    const knownId = uuidv7();
    await executeCommand(await callerOf(user), fixtureCommand(), body(knownId));
    await expect(
      executeCommand(await callerOf(user, new Set()), fixtureCommand(), body(knownId)),
    ).rejects.toBeInstanceOf(AuthError);
    await expect(
      executeCommand(await callerOf(user, new Set()), fixtureCommand(), body(knownId)),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
  });
});
