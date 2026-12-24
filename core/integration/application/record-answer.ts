import type { CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import { findConnection } from '../infra/connection-queries';
import { insertAttempts, type NewAttempt } from '../infra/delivery-attempt-repository';
import { lockDelivery, updateDeliveries, type DeliveryRow } from '../infra/delivery-repository';
import { tryAnswerSchema, type TryAnswer } from './ask-adapter';
import { attemptAudit, deliveryAudit } from './connection-audit';
import { connectionNotFound } from './connections';
import { failTry } from './failed-try';
import { sendingCommand } from './send-run';

const DID_NOT_ARRIVE = 'The document did not arrive. It is sent again.';

/** The lease of the claim ended, and the delivery has moved on since. */
export class ClaimLostError extends Error {
  constructor(deliveryId: string) {
    super(`Delivery ${deliveryId} is not this worker's any more.`);
    this.name = 'ClaimLostError';
  }
}

const recordAnswerSchema = z.object({
  commandId: z.uuidv7(),
  connectionId: z.uuid(),
  runId: z.uuid(),
  deliveryId: z.uuid(),
  /** The version the claim gave the delivery. */
  version: z.number().int(),
  startedAt: z.iso.datetime(),
  answer: tryAnswerSchema,
});
const recordAnswerResultSchema = z.object({ deliveryId: z.uuid() });
type RecordAnswerInput = z.infer<typeof recordAnswerSchema>;

interface RecordedTry {
  readonly after: DeliveryRow;
  readonly attempt: NewAttempt;
}

interface Timing {
  readonly startedAt: Date;
  readonly at: Date;
  readonly waitsMinutes: readonly number[];
}

/** Where the claim sent it. The claim always sets it. */
function sandboxOf({ id, sandbox }: DeliveryRow): boolean {
  if (sandbox === null) {
    throw new Error(`Delivery ${id} has an answer, and does not say where it was sent.`);
  }
  return sandbox;
}

function arrived(
  before: DeliveryRow,
  { found, externalReference }: Extract<TryAnswer, { kind: 'arrived' }>,
  { startedAt, at }: Timing,
): RecordedTry {
  const attemptNumber = before.attemptCount + 1;
  return {
    after: {
      ...before,
      version: before.version + 1,
      status: 'delivered',
      attemptCount: attemptNumber,
      transientFailures: 0,
      nextAttemptAt: null,
      leaseUntil: null,
      errorClass: null,
      errorMessage: null,
      externalSystem: externalReference.system,
      externalDocumentNumber: externalReference.documentNumber,
      externalYear: externalReference.year,
      externalLines: externalReference.lines,
    },
    attempt: {
      deliveryId: before.id,
      attemptNumber,
      trigger: before.attemptCount === 0 ? 'first_try' : 'retry',
      startedAt,
      finishedAt: at,
      outcome: found ? 'found_by_reference' : 'delivered',
      errorClass: null,
      message: null,
      sandbox: sandboxOf(before),
      payload: found ? null : before.record,
    },
  };
}

function recordedTry(before: DeliveryRow, answer: TryAnswer, timing: Timing): RecordedTry {
  const { startedAt, at } = timing;
  const sandbox = sandboxOf(before);
  switch (answer.kind) {
    case 'arrived':
      return arrived(before, answer, timing);
    case 'absent': {
      // The outcome is known now, so the next claim sends it as things are today, and at once.
      const absent = { errorClass: 'system_down', message: DID_NOT_ARRIVE } as const;
      const { after, attempt } = failTry(
        before,
        {
          ...absent,
          startedAt,
          sandbox,
          foundBeforeSending: true,
          retryAfterSeconds: null,
          arrivalCanBeLookedUp: true,
        },
        timing,
      );
      return { after: { ...after, nextAttemptAt: at }, attempt };
    }
    case 'failed':
      return failTry(
        before,
        { ...answer, startedAt, sandbox, foundBeforeSending: !answer.sent },
        timing,
      );
  }
}

/** A document that arrived is settled also when the answer came late, unless someone else has settled it. */
function mayRecord(row: DeliveryRow, { version, answer }: RecordAnswerInput): boolean {
  const isOurs = row.status === 'sending' && row.version === version;
  const isOpen = ['queued', 'waiting', 'held', 'error'].includes(row.status);
  return isOurs || (answer.kind === 'arrived' && isOpen);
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
