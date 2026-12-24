import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition, WriteStamp } from '@loomtiq/write';
import { z } from 'zod';
import { movementKey } from '../domain/intake-plan';
import {
  decideSend,
  type DueRecord,
  type OriginalDelivery,
  type SendingRules,
} from '../domain/send-decision';
import { findFlows } from '../infra/connection-queries';
import type { ConnectionRow } from '../infra/connection-repository';
import { insertAttempts, type NewAttempt } from '../infra/delivery-attempt-repository';
import { lockDueHeads, lockInterrupted } from '../infra/delivery-queue-queries';
import {
  deliveriesByMovement,
  findDeliveriesByOrderingKey,
  updateDeliveries,
  type DeliveryRow,
  type NewDelivery,
} from '../infra/delivery-repository';
import { findUnitMappings } from '../infra/unit-mapping-repository';
import type { IntegrationAdapter } from './adapter-port';
import { attemptAudit, deliveryAudit } from './connection-audit';
import { installedAdapter, lockedConnection } from './connections';
import { draftDeliveries, type RecordPorts } from './delivery-drafts';
import { failTry } from './failed-try';
import type { IntegrationPorts } from './ports';
import {
  deliveryLeaseMs,
  extendRun,
  ownOpenRun,
  sendingCommand,
  sendingFlowKeys,
} from './send-run';

/** The reasons a person reads on the delivery. */
const INTERRUPTED = 'The server stopped while it was sending, so the document may have arrived.';
const EVENT_GONE = 'The stock event of this document is no longer there.';

export type ClaimPorts = Pick<IntegrationPorts, 'adapters' | 'outboxEventsById'> & RecordPorts;

/**
 * What the worker has to do with a claimed delivery: only find out whether it arrived, or send it.
 * One that was tried before is looked up first in either case.
 */
const claimActions = ['send', 'look_up'] as const;

/** A locked delivery before and after the claim, with the try that ended here, if one did. */
interface ClaimChange {
  readonly before: DeliveryRow;
  readonly after: DeliveryRow;
  readonly attempt?: NewAttempt;
  readonly action?: (typeof claimActions)[number];
}

interface ClaimContext {
  readonly connection: ConnectionRow;
  readonly adapter: IntegrationAdapter;
  readonly stamp: WriteStamp;
}

/** A worker that stopped left the outcome open. It is looked up at once, or a person settles it. */
function takeOver(before: DeliveryRow, { connection, adapter, stamp }: ClaimContext): ClaimChange {
  if (before.sandbox === null) {
    throw new Error(`Delivery ${before.id} is being sent, and does not say where to.`);
  }
  const { after, attempt } = failTry(
    before,
    {
      errorClass: 'unknown_outcome',
      message: INTERRUPTED,
      startedAt: before.updatedAt,
      sandbox: before.sandbox,
      foundBeforeSending: false,
      retryAfterSeconds: null,
      arrivalCanBeLookedUp: adapter.capabilities.lookupByReference,
    },
    { at: stamp.at, waitsMinutes: connection.retryWaitsMinutes },
  );
  const nextAttemptAt = after.status === 'waiting' ? stamp.at : null;
  return { before, after: { ...after, nextAttemptAt }, attempt };
}

function stop(
  before: DeliveryRow,
  { reason, sandbox, record }: { reason: string; sandbox: boolean } & Pick<DeliveryRow, 'record'>,
  { connection, stamp: { at } }: ClaimContext,
): ClaimChange {
  const { after, attempt } = failTry(
    before,
    {
      errorClass: 'data',
      message: reason,
      startedAt: at,
      sandbox,
      foundBeforeSending: true,
      retryAfterSeconds: null,
      arrivalCanBeLookedUp: true,
    },
    { at, waitsMinutes: connection.retryWaitsMinutes },
  );
  return { before, after: { ...after, record }, attempt };
}

function claim(
  before: DeliveryRow,
  { connection, stamp }: ClaimContext,
  taken: Pick<DeliveryRow, 'record' | 'sandbox' | 'unitMappingsVersion'> &
    Required<Pick<ClaimChange, 'action'>>,
): ClaimChange {
  const { action, ...target } = taken;
  const leaseUntil = new Date(
    stamp.at.getTime() + deliveryLeaseMs(connection.adapterTimeoutSeconds),
  );
  return {
    before,
    after: {
      ...before,
      ...target,
      status: 'sending',
      nextAttemptAt: null,
      leaseUntil,
      version: before.version + 1,
    },
    action,
  };
}

/** The drafts of the deliveries that have no record yet, by event. A master may have got its code since. */
async function draftsOfMissingRecords(
  tx: AppDatabase,
  ports: ClaimPorts,
  { branchId, heads }: { readonly branchId: string; readonly heads: readonly DeliveryRow[] },
): Promise<ReadonlyMap<string, NewDelivery>> {
  const flowOfEvent = new Map(
    heads
      .filter(({ record }) => record === null)
      .map(({ sourceEventId, flowKey }) => [sourceEventId, flowKey]),
  );
  if (flowOfEvent.size === 0) {
    return new Map();
  }
  const events = await ports.outboxEventsById(tx, [...flowOfEvent.keys()]);
  const taken = events.flatMap((event) => {
    const flowKey = flowOfEvent.get(event.eventId);
    return flowKey ? [{ event, flowKey }] : [];
  });
  const drafts = await draftDeliveries(tx, ports, { branchId, taken });
  return new Map(drafts.map((draft) => [draft.sourceEventId, draft]));
}

async function sendingRules(
  tx: AppDatabase,
  { connection, adapter }: ClaimContext,
): Promise<SendingRules> {
  const { unitMappingsVersion, sandbox } = connection;
  const mappings = await findUnitMappings(tx, {
    connectionId: connection.id,
    setVersion: unitMappingsVersion,
  });
  return {
    sandbox,
    reverses: adapter.capabilities.reverses,
    unitMappingsVersion,
    decimalsOfUnit: new Map(mappings.map(({ unitCode, decimals }) => [unitCode, decimals])),
  };
}

interface SendingFacts {
  readonly rules: SendingRules;
  /** The records that were built now, by event. */
  readonly drafts: ReadonlyMap<string, NewDelivery>;
  /** The deliveries of the same keys, by the event and movement they came from. */
  readonly ofTheirKeys: ReadonlyMap<string, OriginalDelivery>;
}

/** The delivery that a reversal undoes. Null when the delivery reverses nothing. */
function originalOf(head: DeliveryRow, { ofTheirKeys }: SendingFacts): OriginalDelivery | null {
  if (head.orderingKey === head.sourceMovementId) {
    return null;
  }
  const original = ofTheirKeys.get(movementKey(head.sourceEventName, head.orderingKey));
  if (!original) {
    throw new Error(
      `Delivery ${head.id} reverses movement ${head.orderingKey}, which has no delivery here.`,
    );
  }
  return original;
}

function settleOrClaim(head: DeliveryRow, facts: SendingFacts, context: ClaimContext): ClaimChange {
  const draft = facts.drafts.get(head.sourceEventId);
  const record = head.record ?? draft?.record ?? null;
  const content: DueRecord =
    record === null ? { record, noRecordReason: draft?.errorMessage ?? EVENT_GONE } : { record };
  const decision = decideSend({ ...head, ...content }, originalOf(head, facts), facts.rules);
  switch (decision.kind) {
    case 'skip':
      return {
        before: head,
        after: { ...head, status: 'skipped', nextAttemptAt: null, version: head.version + 1 },
      };
    case 'stop':
      return stop(head, { ...decision, record }, context);
    case 'look_up': {
      const { sandbox, unitMappingsVersion } = head;
      return claim(head, context, { record, sandbox, unitMappingsVersion, action: 'look_up' });
    }
    case 'send': {
      const { unitMappingsVersion } = facts.rules;
      const { sandbox } = decision;
      return claim(head, context, { record, sandbox, unitMappingsVersion, action: 'send' });
    }
  }
}

/** Decides each delivery whose turn it is, up to what the connection sends in parallel. */
async function takeDue(
  tx: AppDatabase,
  ports: ClaimPorts,
  context: ClaimContext,
): Promise<ClaimChange[]> {
  const { connection, stamp } = context;
  const connectionId = connection.id;
  const heads = await lockDueHeads(tx, {
    connectionId,
    flowKeys: sendingFlowKeys(connection, await findFlows(tx, [connectionId])),
    at: stamp.at,
    limit: connection.sendsInParallelMax,
  });
  if (heads.length === 0) {
    return [];
  }
  const orderingKeys = heads.map(({ orderingKey }) => orderingKey);
  const ofTheirKeys = await findDeliveriesByOrderingKey(tx, { connectionId, orderingKeys });
  const facts = {
    rules: await sendingRules(tx, context),
    drafts: await draftsOfMissingRecords(tx, ports, { branchId: connection.branchId, heads }),
    ofTheirKeys: deliveriesByMovement(ofTheirKeys),
  };
  return heads.map((head) => settleOrClaim(head, facts, context));
}

const claimSchema = z.object({
  commandId: z.uuidv7(),
  connectionId: z.uuid(),
  runId: z.uuid(),
});
/** It is kept with the command's receipt, so it names the deliveries and leaves their records out. */
const claimResultSchema = z.object({
  claimed: z.array(
    z.object({
      deliveryId: z.uuid(),
      /** The claim is the worker's while the delivery has this version. */
      version: z.number().int(),
      action: z.enum(claimActions),
    }),
  ),
  /** The leases were set for this limit, so the calls of the round have to keep to it. */
  adapterTimeoutSeconds: z.number().int(),
  /** Deliveries whose turn it was, and that need no call: skipped, or stopped for a person. */
  settled: z.number().int().min(0),
});
export type ClaimResult = z.infer<typeof claimResultSchema>;

/**
 * Takes the deliveries of one round, so that the worker can call the adapter outside the
 * transaction. The connection is locked, so two workers never decide at the same time.
 */
export function claimDeliveriesCommand(
  ports: ClaimPorts,
): CommandDefinition<z.infer<typeof claimSchema>, ClaimResult> {
  return {
    ...sendingCommand,
    name: 'claim_deliveries',
    schema: claimSchema,
    commandId: (input) => input.commandId,
    resultSchema: claimResultSchema,
    handle: async ({ tx, input, stamp }) => {
      const connection = await lockedConnection(tx, input.connectionId);
      const run = await ownOpenRun(tx, input);
      const adapter = installedAdapter(ports, connection.adapterKey);
      const context = { connection, adapter, stamp };

      const interrupted = await lockInterrupted(tx, { connectionId: connection.id, at: stamp.at });
      const takenOver = interrupted.map((row) => takeOver(row, context));
      // Stored before the next read, which can claim them again in this round.
      await updateDeliveries(
        tx,
        takenOver.map(({ after }) => after),
        stamp,
      );
      const due = await takeDue(tx, ports, context);
      await updateDeliveries(
        tx,
        due.map(({ after }) => after),
        stamp,
      );

      const changes = [...takenOver, ...due];
      const attempts = changes.flatMap(({ attempt }) => attempt ?? []);
      const written = await insertAttempts(tx, { run, attempts, stamp });
      const claimed = due.flatMap(({ after, action }) =>
        action ? [{ deliveryId: after.id, version: after.version, action }] : [],
      );
      const { adapterTimeoutSeconds } = connection;
      return {
        result: { claimed, adapterTimeoutSeconds, settled: due.length - claimed.length },
        auditedRows: [
          await extendRun(tx, run, { adapterTimeoutSeconds, stamp }),
          ...changes.map((change) => deliveryAudit(change.before, change)),
          ...written.map(attemptAudit),
        ],
      };
    },
  };
}
