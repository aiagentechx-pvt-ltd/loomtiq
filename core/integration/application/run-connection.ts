import type { ErrorClass } from '@loomtiq/contracts';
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
import { throwRejected } from './settled';
import { closeRunCommand, openRunCommand, RunTakenError, sendingFlowKeys } from './send-run';

/** After this a run takes no new round, so that the connections of other companies get their turn. */
const RUN_MS = 5 * MS_PER_MINUTE;

const NOTHING_READ: IntakeCounts = { read: 0, notRouted: 0, deliveriesMade: 0 };

type RunPorts = ClaimPorts & Pick<IntegrationPorts, 'outboxEvents'>;

/** Whether another worker is sending for the connection, or stopped only a moment ago. It refuses an unknown connection. */
async function hasLiveRun(tx: AppDatabase, connectionId: string): Promise<boolean> {
  await connectionInScope(tx, connectionId);
  const open = await findOpenRun(tx, connectionId);
  return open?.leaseUntil != null && open.leaseUntil > new Date();
}

/** Whether a run would find anything to send or take over, or a run to close. */
async function hasWork(tx: AppDatabase, connection: ConnectionRow): Promise<boolean> {
  const connectionId = connection.id;
  const flowKeys = sendingFlowKeys(connection, await findFlows(tx, [connectionId]));
  return (
    (await findOpenRun(tx, connectionId)) !== undefined ||
    (await hasDueDelivery(tx, { connectionId, flowKeys, at: new Date() }))
  );
}

/** More documents would not help a system that is down, asks us to wait, or does not answer. */
const troubleClasses: readonly ErrorClass[] = ['system_down', 'throttled', 'unknown_outcome'];

const isTroubled = (answer: TryAnswer): boolean =>
  answer.kind === 'failed' && troubleClasses.includes(answer.errorClass);

/** Claims, sends and records, round after round, until nothing is due. */
async function sendRounds(
  caller: WriteCaller,
  ports: ClaimPorts,
  { stop, ...run }: SendingRun & { readonly stop: AbortSignal },
): Promise<void> {
  const { runId, connectionId } = run;
  const endsAt = Date.now() + RUN_MS;
  for (let round = 1; !stop.aborted && Date.now() < endsAt; round += 1) {
    const body = { commandId: deriveCommandId(runId, `claim ${round}`), connectionId, runId };
    const claim = await executeCommand(caller, claimDeliveriesCommand(ports), body);
    const answers = await sendClaimed(caller, run, claim.data);
    const { claimed, settled } = claim.data;
    if (claimed.length + settled === 0 || answers.some(isTroubled)) {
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
  const { id: connectionId, adapterKey } = connection;
  const adapter = installedAdapter(ports, adapterKey);
  const { read, notRouted } = counts;
  try {
    const body = { commandId: uuidv7(), connectionId, read, notRouted };
    const { runId } = (await executeCommand(caller, openRunCommand(), body)).data;
    await sendRounds(caller, ports, { runId, connectionId, adapter, stop });
    const commandId = deriveCommandId(runId, 'close');
    await executeCommand(caller, closeRunCommand(), { commandId, connectionId, runId });
  } catch (error) {
    // Another worker sends for this connection, so there is nothing left to do here.
    if (!(error instanceof RunTakenError)) {
      throw error;
    }
  }
}

/** Sends what is due, in a run. When intake read nothing and nothing is due, there is no run. */
async function sendDue(
  caller: WriteCaller,
  ports: ClaimPorts,
  pass: { connectionId: string; counts: IntakeCounts; stop: AbortSignal },
): Promise<void> {
  const { connectionId, counts, stop } = pass;
  const { connection, needsRun } = await withScopedTransaction(
    caller.db,
    caller.auth,
    caller.resolver,
    async (tx) => {
      const found = await connectionInScope(tx, connectionId);
      const isDue = !stop.aborted && (await hasWork(tx, found));
      // Also after `stop`: what intake counted would be lost without a run.
      return { connection: found, needsRun: isDue || counts.read > 0 };
    },
  );
  if (needsRun) {
    await sendInRun(caller, ports, { connection, counts, stop });
  }
}

/**
 * One pass of the worker for a connection: takes in new events, then sends what is due. When intake
 * fails, what is due is still sent, and the error is thrown at the end. A pass that finds nothing
 * writes nothing, and neither does one that finds another worker's run. After `stop` it finishes
 * the documents it is sending and takes no more.
 */
export async function runConnection(
  caller: WriteCaller,
  ports: RunPorts,
  { connectionId, stop }: { readonly connectionId: string; readonly stop: AbortSignal },
): Promise<void> {
  // Before intake: what it counts would be lost, because only a run of our own can keep it.
  const isTaken = await withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    hasLiveRun(tx, connectionId),
  );
  if (isTaken || stop.aborted) {
    return;
  }
  const [intake] = await Promise.allSettled([takeOutboxEvents(caller, ports, connectionId)]);
  const counts = intake.status === 'fulfilled' ? intake.value : NOTHING_READ;
  const [sending] = await Promise.allSettled([
    sendDue(caller, ports, { connectionId, counts, stop }),
  ]);
  throwRejected([intake, sending], `Intake and sending of connection ${connectionId} both failed.`);
}
