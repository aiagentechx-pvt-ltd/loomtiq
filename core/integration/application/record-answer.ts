import type { DeliveryStatus } from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import { findConnection } from '../infra/connection-queries';
import { insertAttempts } from '../infra/delivery-attempt-repository';
import { lockDelivery, updateDeliveries, type DeliveryRow } from '../infra/delivery-repository';
import { tryAnswerSchema, type TryAnswer } from './ask-adapter';
import { attemptAudit, deliveryAudit } from './connection-audit';
import { connectionNotFound } from './connections';
import { failTry, type TriedDelivery } from './failed-try';
import { sendingCommand } from './send-run';

const DID_NOT_ARRIVE = 'The document did not arrive. It is sent again.';

/** The lease of the claim ended, and the delivery has moved on since. */
export class ClaimLostError extends Error {
  constructor(deliveryId: string) {
    super(`Delivery ${deliveryId} is not this worker's any more.`);
    this.name = 'ClaimLostError';
  }
}

export const recordAnswerSchema = z.object({
  commandId: z.uuidv7(),
  connectionId: z.uuid(),
  runId: z.uuid(),
  deliveryId: z.uuid(),
  /** The version the claim gave the delivery. */
  version: z.number().int(),
  /** The target of the claim that is answered. The delivery may have another one by now. */
  sandbox: z.boolean(),
  unitMappingsVersion: z.number().int(),
  startedAt: z.iso.datetime(),
  answer: tryAnswerSchema,
});
const recordAnswerResultSchema = z.object({ deliveryId: z.uuid() });
type RecordAnswerInput = z.infer<typeof recordAnswerSchema>;

/** The try that is answered. */
interface Try {
  readonly sandbox: boolean;
  readonly unitMappingsVersion: number;
  readonly startedAt: Date;
  readonly at: Date;
  readonly waitsMinutes: readonly number[];
}

/** A person has settled it. */
const closedStatuses: readonly DeliveryStatus[] = ['ignored', 'marked_posted'];

function arrived(
  before: DeliveryRow,
  { found, externalReference }: Extract<TryAnswer, { kind: 'arrived' }>,
  { startedAt, at, sandbox, unitMappingsVersion }: Try,
): TriedDelivery {
  const attemptNumber = before.attemptCount + 1;
  const counted = { ...before, version: before.version + 1, attemptCount: attemptNumber };
  // What a person decided is final. The attempt shows that the document is there all the same.
  const settled: DeliveryRow = closedStatuses.includes(before.status)
    ? counted
    : {
        ...counted,
        status: 'delivered',
        transientFailures: 0,
        nextAttemptAt: null,
        leaseUntil: null,
        errorClass: null,
        errorMessage: null,
        sandbox,
        unitMappingsVersion,
        externalSystem: externalReference.system,
        externalDocumentNumber: externalReference.documentNumber,
        externalYear: externalReference.year,
        externalLines: externalReference.lines,
      };
  return {
    after: settled,
    attempt: {
      deliveryId: before.id,
      attemptNumber,
      trigger: before.attemptCount === 0 ? 'first_try' : 'retry',
      startedAt,
      finishedAt: at,
      outcome: found ? 'found_by_reference' : 'delivered',
      errorClass: null,
      message: null,
      sandbox,
      payload: found ? null : before.record,
    },
  };
}

function recordedTry(before: DeliveryRow, answer: TryAnswer, tried: Try): TriedDelivery {
  const { startedAt, at, sandbox } = tried;
  switch (answer.kind) {
    case 'arrived':
      return arrived(before, answer, tried);
    case 'absent': {
      // The outcome is known now, so the next claim sends it as things are today, and at once. Of the
      // known classes, this is the one that is tried again and is no fault of the document.
      const { after, attempt } = failTry(
        before,
        {
          errorClass: 'system_down',
          message: DID_NOT_ARRIVE,
          startedAt,
          sandbox,
          foundBeforeSending: true,
          retryAfterSeconds: null,
          arrivalCanBeLookedUp: true,
        },
        tried,
      );
      return { after: { ...after, nextAttemptAt: at }, attempt };
    }
    case 'failed':
      return failTry(
        before,
        { ...answer, startedAt, sandbox, foundBeforeSending: !answer.sent },
        tried,
      );
  }
}

/** Not settled, and no worker is sending it. */
const openStatuses: readonly DeliveryStatus[] = ['queued', 'waiting', 'held', 'error'];

/** That a document arrived counts also when the answer came late, unless it is known already. */
function mayRecord(row: DeliveryRow, { version, answer }: RecordAnswerInput): boolean {
  const isOurs = row.status === 'sending' && row.version === version;
  return (
    isOurs ||
    (answer.kind === 'arrived' && [...openStatuses, ...closedStatuses].includes(row.status))
  );
}

/** Stores what a try came to: the attempt, and the delivery's next status. */
export function recordAnswerCommand(): CommandDefinition<
  RecordAnswerInput,
  z.infer<typeof recordAnswerResultSchema>
> {
  return {
    ...sendingCommand,
    name: 'record_answer',
    schema: recordAnswerSchema,
    commandId: (input) => input.commandId,
    resultSchema: recordAnswerResultSchema,
    handle: async ({ tx, input, stamp }) => {
      const { connectionId, deliveryId, runId, answer } = input;
      const connection = await findConnection(tx, connectionId);
      if (!connection) {
        throw connectionNotFound(connectionId);
      }
      const before = await lockDelivery(tx, { connectionId, deliveryId });
      if (!before || !mayRecord(before, input)) {
        throw new ClaimLostError(deliveryId);
      }
      const { after, attempt } = recordedTry(before, answer, {
        sandbox: input.sandbox,
        unitMappingsVersion: input.unitMappingsVersion,
        startedAt: new Date(input.startedAt),
        at: stamp.at,
        waitsMinutes: connection.retryWaitsMinutes,
      });
      await updateDeliveries(tx, [after], stamp);
      const run = { id: runId, branchId: connection.branchId };
      const attempts = await insertAttempts(tx, { run, attempts: [attempt], stamp });
      return {
        result: { deliveryId },
        auditedRows: [deliveryAudit(before, { before, after }), ...attempts.map(attemptAudit)],
      };
    },
  };
}
