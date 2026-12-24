import { permissionKey } from '@loomtiq/auth';
import type { OutboundRecordKind } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, CommandDefinition, WriteStamp } from '@loomtiq/write';
import { z } from 'zod';
import { deliverySendSave } from '../domain/permissions';
import { MS_PER_MINUTE } from '../domain/retry-plan';
import type { ConnectionRow, FlowRow } from '../infra/connection-repository';
import { countAttempts } from '../infra/delivery-attempt-repository';
import { findOpenRun, insertRun, updateRun, type RunRow } from '../infra/run-repository';
import { runAudit } from './connection-audit';
import { lockedConnection } from './connections';
import { MS_PER_SECOND } from './time-limit';

/** Time to store the answers after the last adapter call. */
const RECORDING_MS = 30 * MS_PER_SECOND;
/** The run outlives the deliveries it claims, so nobody closes it while they are being sent. */
const RUN_LEASE_MARGIN_MS = MS_PER_MINUTE;

/** What every command of the sending worker shares. */
export const sendingCommand = {
  module: 'integration',
  permission: { kind: 'catalogue', key: permissionKey(deliverySendSave) },
} as const;

/** Another worker sends for this connection, or has closed this worker's run as stopped. */
export class RunTakenError extends Error {
  constructor(connectionId: string) {
    super(`Another worker has the run of connection ${connectionId}.`);
    this.name = 'RunTakenError';
  }
}

/** How long a claimed delivery is the worker's. A retry makes two calls: the look-up and the send. */
export function deliveryLeaseMs(adapterTimeoutSeconds: number): number {
  return 2 * adapterTimeoutSeconds * MS_PER_SECOND + RECORDING_MS;
}

const runLeaseEnd = (at: Date, adapterTimeoutSeconds: number): Date =>
  new Date(at.getTime() + deliveryLeaseMs(adapterTimeoutSeconds) + RUN_LEASE_MARGIN_MS);

/** The flows whose deliveries go out. While the connection is paused, there are none (design section 11). */
export function sendingFlowKeys(
  connection: Pick<ConnectionRow, 'state'>,
  flows: readonly FlowRow[],
): OutboundRecordKind[] {
  return connection.state === 'paused'
    ? []
    : flows.filter(({ state }) => state === 'on').map(({ flowKey }) => flowKey);
}

async function closeRun(tx: AppDatabase, open: RunRow, stamp: WriteStamp): Promise<AuditedRow> {
  const counts = await countAttempts(tx, open.id);
  const closed = { ...counts, finishedAt: stamp.at, leaseUntil: null };
  await updateRun(tx, open, { ...closed, stamp });
  return runAudit(open, { before: open, after: { ...open, ...closed } });
}

const openRunSchema = z.object({
  commandId: z.uuidv7(),
  connectionId: z.uuid(),
  read: z.number().int().min(0),
  notRouted: z.number().int().min(0),
});
const openRunResultSchema = z.object({ runId: z.uuid() });

/** Opens the run of a pass, with what its intake counted. A run whose worker stopped is closed first. */
export function openRunCommand(): CommandDefinition<
  z.infer<typeof openRunSchema>,
  z.infer<typeof openRunResultSchema>
> {
  return {
    ...sendingCommand,
    name: 'open_run',
    schema: openRunSchema,
    commandId: (input) => input.commandId,
    resultSchema: openRunResultSchema,
    handle: async ({ tx, input, stamp }) => {
      const { connectionId, read, notRouted } = input;
      const connection = await lockedConnection(tx, connectionId);
      const open = await findOpenRun(tx, connectionId);
      if (open?.leaseUntil && open.leaseUntil > stamp.at) {
        throw new RunTakenError(connectionId);
      }
      const closed = open ? [await closeRun(tx, open, stamp)] : [];
      const opened = await insertRun(tx, {
        branchId: connection.branchId,
        connectionId,
        leaseUntil: runLeaseEnd(stamp.at, connection.adapterTimeoutSeconds),
        read,
        notRouted,
        stamp,
      });
      return {
        result: { runId: opened.id },
        auditedRows: [...closed, runAudit(opened, { after: opened })],
      };
    },
  };
}

/** The open run of the locked connection, when it is still this worker's. */
export async function ownOpenRun(
  tx: AppDatabase,
  { connectionId, runId }: { readonly connectionId: string; readonly runId: string },
): Promise<RunRow> {
  const open = await findOpenRun(tx, connectionId);
  if (open?.id !== runId) {
    throw new RunTakenError(connectionId);
  }
  return open;
}

/** Gives the run time for one more round. */
export async function extendRun(
  tx: AppDatabase,
  open: RunRow,
  { adapterTimeoutSeconds, stamp }: { adapterTimeoutSeconds: number; stamp: WriteStamp },
): Promise<AuditedRow> {
  const leaseUntil = runLeaseEnd(stamp.at, adapterTimeoutSeconds);
  await updateRun(tx, open, { leaseUntil, stamp });
  return runAudit(open, { before: open, after: { ...open, leaseUntil } });
}

const closeRunSchema = z.object({
  commandId: z.uuidv7(),
  connectionId: z.uuid(),
  runId: z.uuid(),
});
const closeRunResultSchema = z.object({ runId: z.uuid() });

export function closeRunCommand(): CommandDefinition<
  z.infer<typeof closeRunSchema>,
  z.infer<typeof closeRunResultSchema>
> {
  return {
    ...sendingCommand,
    name: 'close_run',
    schema: closeRunSchema,
    commandId: (input) => input.commandId,
    resultSchema: closeRunResultSchema,
    handle: async ({ tx, input, stamp }) => {
      await lockedConnection(tx, input.connectionId);
      const open = await ownOpenRun(tx, input);
      return {
        result: { runId: open.id },
        auditedRows: [await closeRun(tx, open, stamp)],
      };
    },
  };
}
