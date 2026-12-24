import type { AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { deriveCommandId, executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ConnectionRow } from '../infra/connection-repository';
import {
  findDeliveries,
  findDeliveriesByOrderingKey,
  type DeliveryOfKey,
} from '../infra/delivery-repository';
import type { IntegrationAdapter, OutboundDocument } from './adapter-port';
import { askAdapter, type ClaimedDocument, type TryAnswer } from './ask-adapter';
import type { ClaimResult } from './claim-deliveries';
import { ClaimLostError, recordAnswerCommand } from './record-answer';
import { MS_PER_SECOND } from './time-limit';

export interface SendingRun {
  readonly runId: string;
  readonly connection: ConnectionRow;
  readonly adapter: IntegrationAdapter;
}

interface ClaimedSend extends ClaimedDocument {
  readonly version: number;
  readonly sandbox: boolean;
}

/** The document a reversal undoes, as the external system knows it. It is delivered or marked posted. */
function originalDocument(original: DeliveryOfKey): OutboundDocument['original'] {
  const { id, externalSystem, externalDocumentNumber, externalYear, externalLines } = original;
  if (externalSystem === null || externalLines === null) {
    throw new Error(`Delivery ${id} is being reversed, and has no external reference.`);
  }
  return {
    reference: id,
    externalReference: {
      system: externalSystem,
      documentNumber: externalDocumentNumber,
      year: externalYear,
      lines: externalLines,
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
  const orderingKeys = rows
    .filter(({ orderingKey, sourceMovementId }) => orderingKey !== sourceMovementId)
    .map(({ orderingKey }) => orderingKey);
  const ofTheirKeys = await findDeliveriesByOrderingKey(tx, { connectionId, orderingKeys });
  return rows.flatMap((row) => {
    const claim = claims.get(row.id);
    // Another worker has taken it over since, so it is not ours to send.
    if (!claim || row.version !== claim.version || row.record === null || row.sandbox === null) {
      return [];
    }
    const { id: reference, record, sandbox, orderingKey, sourceMovementId } = row;
    const original =
      orderingKey === sourceMovementId
        ? undefined
        : ofTheirKeys.find((other) => other.sourceMovementId === orderingKey);
    return [
      {
        document: { reference, record, original: original ? originalDocument(original) : null },
        action: claim.action,
        version: claim.version,
        sandbox,
        triedBefore: row.attemptCount > 0,
        outcomeUnknown: row.errorClass === 'unknown_outcome',
      },
    ];
  });
}

/** Calls the adapter and stores what came of it. */
async function sendOne(
  caller: WriteCaller,
  { runId, connection, adapter }: SendingRun,
  claimed: ClaimedSend,
): Promise<TryAnswer> {
  const { id: connectionId, tenantId, settings, adapterTimeoutSeconds } = connection;
  const { version, sandbox, document } = claimed;
  const startedAt = new Date().toISOString();
  const answer = await askAdapter(
    {
      adapter,
      target: { tenantId, connectionId, settings, sandbox },
      limitMs: adapterTimeoutSeconds * MS_PER_SECOND,
    },
    claimed,
  );
  const deliveryId = document.reference;
  try {
    await executeCommand(caller, recordAnswerCommand(), {
      commandId: deriveCommandId(runId, `record ${deliveryId} ${version}`),
      connectionId,
      runId,
      deliveryId,
      version,
      startedAt,
      answer,
    });
  } catch (error) {
    // The worker that has it now looks the document up, so this answer is not needed.
    if (!(error instanceof ClaimLostError)) {
      throw error;
    }
  }
  return answer;
}

/**
 * Sends what a round claimed, all at once, outside any transaction. When one answer cannot be
 * stored, the others still are, and the error is thrown then.
 */
export async function sendClaimed(
  caller: WriteCaller,
  run: SendingRun,
  claimed: ClaimResult['claimed'],
): Promise<TryAnswer[]> {
  const documents = await withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    readClaimed(tx, run.connection.id, claimed),
  );
  const tries = await Promise.allSettled(
    documents.map((document) => sendOne(caller, run, document)),
  );
  return tries.map((settled) => {
    if (settled.status === 'rejected') {
      throw settled.reason;
    }
    return settled.value;
  });
}
