import { z } from 'zod';
import { withAuditedTransaction, type AuditActor } from '@loomtiq/audit';
import { AuthError } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  verifiedAuthOnly,
  withScopedTransaction,
  type ResolvedScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { findReceipt, insertReceipt } from '../infra/receipt-repository';
import { appendAuditedRows } from './audit-rows';
import { WriteError, WriteErrorCode, writeErrorMessage } from './envelope';
import { assertAllowed, parseWriteBody } from './guard';
import { payloadHash } from './payload-hash';
import {
  fixedScopeResolver,
  type AuditedRow,
  type WriteCaller,
  type WritePermission,
} from './pipeline';
import type { WriteStamp } from './stamp';

export interface CommandSession<TInput> {
  readonly tx: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly scope: ResolvedScope;
  readonly actor: AuditActor;
  readonly input: TInput;
  readonly stamp: WriteStamp;
  readonly changeSetId: string;
  /** Another command in this transaction and change set (ADR-0025 / D32). */
  readonly executeNested: <NestedInput, NestedResult>(
    command: CommandDefinition<NestedInput, NestedResult>,
    body: unknown,
  ) => Promise<NestedResult>;
}

export interface CommandDefinition<TInput, TResult> {
  readonly module: string;
  readonly name: string;
  readonly permission: WritePermission;
  readonly schema: z.ZodType<TInput>;
  readonly commandId: (input: TInput) => string;
  readonly resultSchema: z.ZodType<TResult>;
  readonly handle: (
    session: CommandSession<TInput>,
  ) => Promise<{ result: TResult; auditedRows: readonly AuditedRow[] }>;
}

/** Same envelope key as executeWrite / writeSuccessSchema. */
type CommandSuccess<TResult> = Record<'data', TResult>;

function success<TResult>(result: TResult): CommandSuccess<TResult> {
  return { ['data']: result };
}

export async function executeCommand<TInput, TResult>(
  caller: WriteCaller,
  command: CommandDefinition<TInput, TResult>,
  body: unknown,
): Promise<CommandSuccess<TResult>> {
  const auth = verifiedAuthOnly(caller.auth, caller.request);
  const type = `${command.module}.${command.name}`;
  const scope = await caller.resolver.resolve(auth);
  try {
    return await withAuditedTransaction(
      caller.db,
      auth,
      fixedScopeResolver(scope),
      caller.actor,
      async (tx, changeSetId) =>
        success(await runCommandSteps({ tx, changeSetId, caller, command, body, auth, scope })),
      caller.request,
    );
  } catch (error) {
    // Auth only: never leak a replayed result. WriteError still recovers (INV-T03d decision 9).
    if (error instanceof AuthError) {
      throw error;
    }
    const recovered = await peerReceipt({ caller, command, body, auth, scope, type });
    if (recovered) {
      return recovered;
    }
    throw error;
  }
}

async function runCommandSteps<TInput, TResult>(input: {
  tx: AppDatabase;
  changeSetId: string;
  caller: WriteCaller;
  command: CommandDefinition<TInput, TResult>;
  body: unknown;
  auth: VerifiedAuthContext;
  scope: ResolvedScope;
}): Promise<TResult> {
  const { tx, changeSetId, caller, command, body, auth, scope } = input;
  const type = `${command.module}.${command.name}`;
  await assertAllowed({ caller, permission: command.permission, tx, auth, scope });
  const parsed = parseWriteBody(command.schema, body);
  const hash = payloadHash(parsed);
  const commandId = command.commandId(parsed);
  const existing = await findReceipt(tx, commandId);
  if (existing) {
    return replayOrConflict({ command, existing, hash, type }).data;
  }
  const stamp: WriteStamp = {
    tenantId: auth.tenantId,
    actorId: caller.actor.id,
    at: new Date(),
    version: 1,
  };
  const executeNested = <NestedInput, NestedResult>(
    nested: CommandDefinition<NestedInput, NestedResult>,
    nestedBody: unknown,
  ) => runCommandSteps({ tx, changeSetId, caller, command: nested, body: nestedBody, auth, scope });
  const handled = await command.handle({
    tx,
    auth,
    scope,
    actor: caller.actor,
    input: parsed,
    stamp,
    changeSetId,
    executeNested,
  });
  await appendAuditedRows(tx, { module: command.module, rows: handled.auditedRows });
  await insertReceipt(tx, {
    tenantId: auth.tenantId,
    commandId,
    commandType: type,
    payloadHash: hash,
    result: handled.result,
  });
  return handled.result;
}

async function peerReceipt<TInput, TResult>(input: {
  caller: WriteCaller;
  command: CommandDefinition<TInput, TResult>;
  body: unknown;
  auth: VerifiedAuthContext;
  scope: ResolvedScope;
  type: string;
}): Promise<CommandSuccess<TResult> | null> {
  let parsed: TInput;
  try {
    parsed = parseWriteBody(input.command.schema, input.body);
  } catch {
    return null;
  }
  const row = await withScopedTransaction(
    input.caller.db,
    input.auth,
    fixedScopeResolver(input.scope),
    (tx) => findReceipt(tx, input.command.commandId(parsed)),
    input.caller.request,
  );
  return row
    ? replayOrConflict({
        command: input.command,
        existing: row,
        hash: payloadHash(parsed),
        type: input.type,
      })
    : null;
}

function replayOrConflict<TInput, TResult>(input: {
  command: CommandDefinition<TInput, TResult>;
  existing: { commandType: string; payloadHash: string; result: unknown; commandId: string };
  hash: string;
  type: string;
}): CommandSuccess<TResult> {
  const { command, existing, hash, type } = input;
  if (existing.payloadHash !== hash || existing.commandType !== type) {
    throw new WriteError(
      WriteErrorCode.idempotencyConflict,
      writeErrorMessage(WriteErrorCode.idempotencyConflict),
    );
  }
  const stored = command.resultSchema.safeParse(existing.result);
  if (!stored.success) {
    throw new Error(`Stored result for command ${existing.commandId} no longer fits type ${type}.`);
  }
  return success(stored.data);
}
