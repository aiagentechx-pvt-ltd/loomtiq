import type { AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { deriveCommandId, executeCommand, type WriteCaller } from '@loomtiq/write';
import type { z } from 'zod';
import { movementKey } from '../domain/intake-plan';
import type { ConnectionRow } from '../infra/connection-repository';
import {
  deliveriesByMovement,
  findDeliveries,
  findDeliveriesByOrderingKey,
  type DeliveryOfKey,
  type DeliveryRow,
} from '../infra/delivery-repository';
import type { IntegrationAdapter, OutboundDocument } from './adapter-port';
import { askAdapter, type ClaimedDocument, type TryAnswer } from './ask-adapter';
import type { ClaimResult } from './claim-deliveries';
import { connectionInScope } from './read-connections';
import { ClaimLostError, recordAnswerCommand, recordAnswerSchema } from './record-answer';
import { throwRejected } from './settled';
import { MS_PER_SECOND } from './time-limit';

/** How often an answer is written before the worker gives up on it. */
const STORE_TRIES_MAX = 3;

export interface SendingRun {
  readonly runId: string;
  readonly connectionId: string;
  readonly adapter: IntegrationAdapter;
}

/** The connection as it is in this round. */
interface SendingTarget {
  readonly connection: ConnectionRow;
  readonly limitMs: number;
}

interface ClaimedSend extends ClaimedDocument {
  readonly version: number;
  readonly sandbox: boolean;
  readonly unitMappingsVersion: number;
}

/** The document a reversal undoes, as the external system knows it. Null when nothing is reversed. */
function originalDocument(
  row: DeliveryRow,
  ofTheirKeys: ReadonlyMap<string, DeliveryOfKey>,
): OutboundDocument['original'] {
  if (row.orderingKey === row.sourceMovementId) {
    return null;
  }
  const original = ofTheirKeys.get(movementKey(row.sourceEventName, row.orderingKey));
  if (!original?.externalSystem || !original.externalLines) {
    throw new Error(
      `Delivery ${row.id} reverses movement ${row.orderingKey}, which has no external reference.`,
    );
  }
  return {
    reference: original.id,
    externalReference: {
      system: original.externalSystem,
      documentNumber: original.externalDocumentNumber,
      year: original.externalYear,
      lines: original.externalLines,
    },
  };
}

/** The claimed deliveries with their records and originals, in two reads for all of them. */
async function readClaimed(
  tx: AppDatabase,
  connectionId: string,
  claimed: ClaimResult['claimed'],
): Promise<ClaimedSend[]> {
  const claims = new Map(claimed.map((claim) => [claim.deliveryId, claim]));
  const rows = await findDeliveries(tx, { connectionId, deliveryIds: [...claims.keys()] });
  const orderingKeys = rows.map(({ orderingKey }) => orderingKey);
  const ofTheirKeys = deliveriesByMovement(
    await findDeliveriesByOrderingKey(tx, { connectionId, orderingKeys }),
  );
  return rows.flatMap((row) => {
    const { id: reference, record, sandbox, unitMappingsVersion } = row;
    const claim = claims.get(reference);
    // Another worker has taken it over since, so it is not ours to send.
    if (row.version !== claim?.version) {
      return [];
    }
    if (record === null || sandbox === null || unitMappingsVersion === null) {
      throw new Error(`Delivery ${reference} was claimed without a record or a target.`);
    }
    return [
      {
        document: { reference, record, original: originalDocument(row, ofTheirKeys) },
        action: claim.action,
        version: claim.version,
        sandbox,
        unitMappingsVersion,
        triedBefore: row.attemptCount > 0,
        outcomeUnknown: row.errorClass === 'unknown_outcome',
      },
    ];
  });
}

/**
 * Stores an answer. It is tried again at once after a fault, because an answer that is lost has to be
 * looked up, or searched for by a person.
 */
async function storeAnswer(
  caller: WriteCaller,
  body: z.input<typeof recordAnswerSchema>,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await executeCommand(caller, recordAnswerCommand(), body);
      return;
    } catch (error) {
      // The worker that has it now looks the document up, so this answer is not needed.
      if (error instanceof ClaimLostError) {
        return;
      }
      if (attempt === STORE_TRIES_MAX) {
        throw error;
      }
    }
  }
}

/** Calls the adapter and stores what came of it. */
async function sendOne(
  caller: WriteCaller,
  { runId, adapter, connection, limitMs }: SendingRun & SendingTarget,
  claimed: ClaimedSend,
): Promise<TryAnswer> {
  const { id: connectionId, tenantId, settings } = connection;
  const { version, sandbox, unitMappingsVersion, document } = claimed;
  const startedAt = new Date().toISOString();
  const target = { tenantId, connectionId, settings, sandbox };
  const answer = await askAdapter({ adapter, target, limitMs }, claimed);
  const deliveryId = document.reference;
  await storeAnswer(caller, {
    commandId: deriveCommandId(runId, `record ${deliveryId} ${version}`),
    connectionId,
    runId,
    deliveryId,
    version,
    sandbox,
    unitMappingsVersion,
    startedAt,
    answer,
  });
  return answer;
}

/**
 * Sends what a round claimed, all at once, outside any transaction. When one answer cannot be
 * stored, the others still are, and the error is thrown then. The connection is read again for each
 * round, because a person can change it while the run is going on.
 */
export async function sendClaimed(
  caller: WriteCaller,
  run: SendingRun,
  { claimed, adapterTimeoutSeconds }: ClaimResult,
): Promise<TryAnswer[]> {
  const { connection, documents } = await withScopedTransaction(
    caller.db,
    caller.auth,
    caller.resolver,
    async (tx) => ({
      connection: await connectionInScope(tx, run.connectionId),
      documents: await readClaimed(tx, run.connectionId, claimed),
    }),
  );
  const target = { ...run, connection, limitMs: adapterTimeoutSeconds * MS_PER_SECOND };
  const tries = await Promise.allSettled(
    documents.map((document) => sendOne(caller, target, document)),
  );
  throwRejected(tries, `Run ${run.runId} could not store several answers.`);
  return tries.flatMap((settled) => (settled.status === 'fulfilled' ? [settled.value] : []));
}
