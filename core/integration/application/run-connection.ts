import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { deriveCommandId, executeCommand, type WriteCaller } from '@loomtiq/write';
import { MS_PER_MINUTE } from '../domain/retry-plan';
import { findFlows } from '../infra/connection-queries';
import type { ConnectionRow } from '../infra/connection-repository';
import { hasDueDelivery } from '../infra/delivery-queue-queries';
import { findOpenRun } from '../infra/run-repository';
import type { TryAnswer } from './ask-adapter';
import { claimDeliveriesCommand, type ClaimPorts } from './claim-deliveries';
import { installedAdapter } from './connections';
import { takeOutboxEvents, type IntakeCounts } from './intake';
import type { IntegrationPorts } from './ports';
import { connectionInScope } from './read-connections';
import { sendClaimed, type SendingRun } from './send-claimed';
import { closeRunCommand, openRunCommand, RunTakenError, sendingFlowKeys } from './send-run';

/** After this a run takes no new round, so that the connections of other companies get their turn. */
const RUN_MS = 5 * MS_PER_MINUTE;

type RunPorts = ClaimPorts & Pick<IntegrationPorts, 'outboxEvents'>;

/** The connection, and whether a run would find anything to send, take over or close. */
async function findWork(
  tx: AppDatabase,
  connectionId: string,
): Promise<{ connection: ConnectionRow; hasWork: boolean }> {
  const connection = await connectionInScope(tx, connectionId);
  const flowKeys = sendingFlowKeys(connection, await findFlows(tx, [connectionId]));
  const at = new Date();
  const open = await findOpenRun(tx, connectionId);
  const hasStoppedRun = open?.leaseUntil != null && open.leaseUntil <= at;
  const hasWork = hasStoppedRun || (await hasDueDelivery(tx, { connectionId, flowKeys, at }));
  return { connection, hasWork };
}

/** The external system is down, asks us to wait, or did not answer: more documents would not help it. */
const isTroubled = (answer: TryAnswer): boolean =>
  answer.kind === 'failed' &&
  ['system_down', 'throttled', 'unknown_outcome'].includes(answer.errorClass);

/** Claims, sends and records, round after round, until nothing is due. */
async function sendRounds(
  caller: WriteCaller,
  ports: ClaimPorts,
  { stop, ...run }: SendingRun & { readonly stop: AbortSignal },
): Promise<void> {
  const { runId, connection } = run;
  const endsAt = Date.now() + RUN_MS;
  for (let round = 1; !stop.aborted && Date.now() < endsAt; round += 1) {
    const commandId = deriveCommandId(runId, `claim ${round}`);
    const body = { commandId, connectionId: connection.id, runId };
    const claim = await executeCommand(caller, claimDeliveriesCommand(ports), body);
    const { claimed, settled } = claim.data;
    const answers = await sendClaimed(caller, run, claimed);
    const nothingWasDue = claimed.length + settled === 0;
    if (nothingWasDue || answers.some(isTroubled)) {
      return;
    }
  }
}

/** One run. After an error it stays open until its lease ends, so a fault is not repeated at once. */
async function sendInRun(
  caller: WriteCaller,
  ports: ClaimPorts,
  pass: { connection: ConnectionRow; counts: IntakeCounts; stop: AbortSignal },
): Promise<void> {
  const { connection, counts, stop } = pass;
  const connectionId = connection.id;
  const adapter = installedAdapter(ports, connection.adapterKey);
  const { read, notRouted } = counts;
  try {
    const opened = await executeCommand(caller, openRunCommand(), {
      commandId: uuidv7(),
      connectionId,
      read,
      notRouted,
    });
    const { runId } = opened.data;
    await sendRounds(caller, ports, { runId, connection, adapter, stop });
    const commandId = deriveCommandId(runId, 'close');
    await executeCommand(caller, closeRunCommand(), { commandId, connectionId, runId });
  } catch (error) {
    // Another worker sends for this connection, so there is nothing left to do here.
    if (!(error instanceof RunTakenError)) {
      throw error;
    }
  }
}

/**
 * One pass of the worker for a connection: takes in new events, then sends what is due. When intake
 * fails, what is due is still sent, and the error is thrown at the end. A pass that finds nothing
 * writes nothing. After `stop` it finishes the documents it is sending and takes no more.
 */
export async function runConnection(
  caller: WriteCaller,
  ports: RunPorts,
  { connectionId, stop }: { readonly connectionId: string; readonly stop: AbortSignal },
): Promise<void> {
  const [intake] = await Promise.allSettled([takeOutboxEvents(caller, ports, connectionId)]);
  const counts =
    intake.status === 'fulfilled' ? intake.value : { read: 0, notRouted: 0, deliveriesMade: 0 };
  const { connection, hasWork } = await withScopedTransaction(
    caller.db,
    caller.auth,
    caller.resolver,
    (tx) => findWork(tx, connectionId),
  );
  if (!stop.aborted && (hasWork || counts.read > 0)) {
    await sendInRun(caller, ports, { connection, counts, stop });
  }
  if (intake.status === 'rejected') {
    throw intake.reason;
  }
}
