import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { expectCheckViolation, postgresCode } from '@loomtiq/testing';
import { findReceipt } from '../../infra/receipt-repository';
import { commandReceipt } from '../../infra/schema';
import { executeCommand, WriteErrorCode } from '../../src';
import {
  asTenant,
  body,
  callerOf,
  corporateUser,
  counts,
  database,
  fixtureCommand,
  gatedHandle,
  okRow,
  resultSchema,
  waitForReceipt,
  type FixtureResult,
  type TrackedFixture,
} from './command-fixture';

describe('INV-T03 command receipt', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-T03 TC1 a new command is applied and receipted', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const command = fixtureCommand();
    const result = await executeCommand(await callerOf(user), command, body(commandId));
    expect(result.data).toEqual({ documentId: expect.any(String), quantity: '10' });
    expect(command.calls()).toBe(1);
    expect(await counts(user)).toEqual({ receipts: 1, audits: 2 });
    const receipt = await asTenant(user, (tx) => findReceipt(tx, commandId));
    expect(receipt).toEqual(
      expect.objectContaining({
        tenantId: user.tenantId,
        commandId,
        commandType: 'write.fixture',
        result: result.data,
      }),
    );
    expect(receipt?.payloadHash).toHaveLength(64);
    expect(receipt?.createdAt).toBeInstanceOf(Date);
  });

  it('INV-T03 TC2 twice with an identical body returns the first result and does nothing else', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const command = fixtureCommand();
    const caller = await callerOf(user);
    const first = await executeCommand(caller, command, body(commandId));
    const before = await counts(user);
    expect(await executeCommand(caller, command, body(commandId))).toEqual(first);
    expect(command.calls()).toBe(1);
    expect(await counts(user)).toEqual(before);
  });

  it('INV-T03 TC3 key order and a defaulted field both replay', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const command = fixtureCommand();
    const caller = await callerOf(user);
    const first = await executeCommand(caller, command, {
      lines: [{ code: 'a' }],
      quantity: '10',
      commandId,
    });
    expect(
      await executeCommand(caller, command, {
        commandId,
        note: '',
        quantity: '10',
        lines: [{ code: 'a' }],
      }),
    ).toEqual(first);
    expect(command.calls()).toBe(1);
  });

  it('INV-T03 TC4 a stored result that no longer fits resultSchema throws naming commandId and type', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const caller = await callerOf(user);
    await executeCommand(caller, fixtureCommand(), body(commandId));
    const strict = fixtureCommand({
      resultSchema: resultSchema.extend({
        extra: z.string(),
      }) as unknown as z.ZodType<FixtureResult>,
    });
    await expect(executeCommand(caller, strict, body(commandId))).rejects.toThrow(
      new RegExp(`${commandId}[\\s\\S]*write\\.fixture|write\\.fixture[\\s\\S]*${commandId}`),
    );
  });

  it('INV-T03 TC5 a changed quantity is idempotency_conflict and writes nothing', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const command = fixtureCommand();
    const caller = await callerOf(user);
    await executeCommand(caller, command, body(commandId, '10'));
    const before = await counts(user);
    const calls = command.calls();
    await expect(executeCommand(caller, command, body(commandId, '11'))).rejects.toMatchObject({
      code: WriteErrorCode.idempotencyConflict,
      status: 409,
    });
    expect(command.calls()).toBe(calls);
    expect(await counts(user)).toEqual(before);
  });

  it('INV-T03 TC6 the same id under another command type is idempotency_conflict', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const caller = await callerOf(user);
    await executeCommand(caller, fixtureCommand(), body(commandId));
    await expect(
      executeCommand(caller, fixtureCommand({ name: 'other' }), body(commandId)),
    ).rejects.toMatchObject({ code: WriteErrorCode.idempotencyConflict });
  });

  it('INV-T03 TC8 a caller without permission with a known commandId gets AUTH-005 and no result', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    await executeCommand(await callerOf(user), fixtureCommand(), body(commandId));
    const denied = await callerOf(user, new Set());
    await expect(executeCommand(denied, fixtureCommand(), body(commandId))).rejects.toBeInstanceOf(
      AuthError,
    );
    await expect(executeCommand(denied, fixtureCommand(), body(commandId))).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
  });

  it('INV-T03 TC9 an invalid body with a new commandId is WRITE-001 with no receipt or audit', async () => {
    const user = corporateUser(0);
    const before = await counts(user);
    await expect(
      executeCommand(await callerOf(user), fixtureCommand(), {
        commandId: uuidv7(),
        quantity: '10',
      }),
    ).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
      fields: expect.arrayContaining([expect.objectContaining({ field: expect.any(String) })]),
    });
    expect(await counts(user)).toEqual(before);
  });

  it('INV-T03 TC10 a failure leaves nothing; a retry with the same id succeeds', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    let fail = true;
    const command = fixtureCommand({
      handle: async (session) => {
        if (fail) {
          throw new Error('handler failed');
        }
        return okRow(session);
      },
    });
    await expect(executeCommand(await callerOf(user), command, body(commandId))).rejects.toThrow(
      'handler failed',
    );
    expect(await counts(user)).toEqual({ receipts: 0, audits: 0 });
    fail = false;
    await expect(
      executeCommand(await callerOf(user), command, body(commandId)),
    ).resolves.toMatchObject({ ['data']: { quantity: '10' } });
    expect(await counts(user)).toMatchObject({ receipts: 1 });
  });

  async function bothConcurrent(
    user: ReturnType<typeof corporateUser>,
    command: TrackedFixture,
    commandId: string,
  ) {
    const caller = await callerOf(user);
    const [left, right] = await Promise.all([
      executeCommand(caller, command, body(commandId)),
      executeCommand(caller, command, body(commandId)),
    ]);
    expect(left).toEqual(right);
    expect(await counts(user)).toEqual({ receipts: 1, audits: 2 });
  }

  it('INV-T03 TC11 two concurrent calls give one receipt and equal results', async () => {
    const user = corporateUser(0);
    await bothConcurrent(user, gatedHandle(), uuidv7());
  });

  it('INV-T03 TC12 concurrent second handler error still returns the first result', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const command = gatedHandle(async () => {
      await waitForReceipt(user, commandId);
      throw new Error('second failed after first');
    });
    await bothConcurrent(user, command, commandId);
  });

  it('INV-T03 TC13 two tenants with the same commandId each get their own result', async () => {
    const a = corporateUser(0);
    const b = corporateUser(1);
    const commandId = uuidv7();
    const command = fixtureCommand();
    const resultA = await executeCommand(await callerOf(a), command, body(commandId, '1'));
    const resultB = await executeCommand(await callerOf(b), command, body(commandId, '2'));
    expect(resultA.data.quantity).toBe('1');
    expect(resultB.data.quantity).toBe('2');
    expect(resultA.data.documentId).not.toBe(resultB.data.documentId);
  });

  it('INV-T03 TC14 tenant B reads none of A; a session with no tenant reads none', async () => {
    const a = corporateUser(0);
    const b = corporateUser(1);
    await executeCommand(await callerOf(a), fixtureCommand(), body(uuidv7()));
    expect(await asTenant(b, (tx) => tx.select().from(commandReceipt))).toEqual([]);
    expect(await database.app.select().from(commandReceipt)).toEqual([]);
  });

  it('INV-T03 TC15 an insert claiming the other tenant id fails the RLS check', async () => {
    const a = corporateUser(0);
    const b = corporateUser(1);
    await expectCheckViolation(() =>
      asTenant(a, (tx) =>
        tx.insert(commandReceipt).values({
          tenantId: b.tenantId,
          commandId: uuidv7(),
          commandType: 'write.fixture',
          payloadHash: 'a'.repeat(64),
          result: { ok: true },
        }),
      ),
    );
  });

  it('INV-T03 TC16 update from the app role fails with SQLSTATE 42501; delete succeeds', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    await executeCommand(await callerOf(user), fixtureCommand(), body(commandId));
    await expect(
      asTenant(user, (tx) =>
        tx
          .update(commandReceipt)
          .set({ payloadHash: 'b'.repeat(64) })
          .where(eq(commandReceipt.commandId, commandId)),
      ),
    ).rejects.toSatisfy((error: unknown) => postgresCode(error) === '42501');
    await asTenant(user, (tx) =>
      tx.delete(commandReceipt).where(eq(commandReceipt.commandId, commandId)),
    );
    expect(await counts(user)).toMatchObject({ receipts: 0 });
  });
});
