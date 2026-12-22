import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import {
  labelKinds,
  labelSubjectKinds,
  labellingErrors,
  printOutcomes,
  printResultSchema,
  type PrintResult,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { PrintRefusedError, type SendOutcome } from '@loomtiq/print';
import { withScopedTransaction } from '@loomtiq/tenancy';
import {
  deriveCommandId,
  executeCommand,
  WriteError,
  WriteErrorCode,
  type AuditedRow,
  type CommandDefinition,
  type WriteStamp,
  type WriteCaller,
} from '@loomtiq/write';
import { z } from 'zod';
import {
  findLatestOutcome,
  findPrintJob,
  insertPrintJob,
  insertPrintOutcome,
} from '../infra/print-job-repository';
import type { LabelKind } from '../domain/label-kind-rules';
import { prepareLabelJob, type LabelJob } from './label-job';
import type { LabellingPorts } from './ports';
import { LabellingRefusal, printFlowErrors } from './refusal';
import { assertBranchInScope } from './save-printer';

/** What the command factory closes over: the request's branch and the host's ports, never body fields. */
export interface PrintFlowOptions {
  readonly branchId: string;
  readonly ports: Pick<LabellingPorts, 'labelSubjects' | 'labelTemplates' | 'sender'>;
}

const OUTCOME_PURPOSE = 'print-outcome';

/** The first transaction's result, kept in the receipt: the job and its branch, before it is sent. */
export const storedPrintSchema = printResultSchema
  .omit({ outcome: true })
  .extend({ printerId: z.uuid(), branchId: z.uuid() });
export type StoredPrint = z.infer<typeof storedPrintSchema>;

const outcomeCommandSchema = z.object({
  commandId: z.uuid(),
  jobId: z.uuid(),
  outcome: z.enum(printOutcomes),
});
type OutcomeCommand = z.infer<typeof outcomeCommandSchema>;
const outcomeResultSchema = z.object({ outcome: z.enum(printOutcomes) });

/** The route's success envelope, as `executeCommand` gives it. */
export type PrintAnswer = Record<'data', PrintResult>;

/** A stored job's words, checked against the contract lists so a resend renders what was asked. */
const storedJobSchema = z.object({
  printerId: z.uuid(),
  kind: z.enum(labelKinds),
  copies: z.number().int(),
  labels: z.array(z.object({ subjectKind: z.enum(labelSubjectKinds), subjectId: z.uuid() })),
});

/** Appends one send attempt of a job: the flow's second, short write. */
function recordOutcomeCommand(
  options: PrintFlowOptions,
  permission: string,
): CommandDefinition<OutcomeCommand, z.infer<typeof outcomeResultSchema>> {
  return {
    module: 'labelling',
    name: 'record_print_outcome',
    permission: { kind: 'catalogue', key: permission },
    schema: outcomeCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: outcomeResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      const { branchId } = options;
      assertBranchInScope(scope, branchId);
      const id = uuidv7();
      const { jobId, outcome } = input;
      await insertPrintOutcome(tx, {
        outcome: { id, branchId, jobId, outcome, attemptedAt: stamp.at },
        stamp,
      });
      const fields = [
        { field: 'job_id', after: jobId },
        { field: 'outcome', after: outcome },
      ];
      return {
        result: { outcome },
        auditedRows: [
          { entity: 'print_job_outcome', entityId: id, action: 'insert', branchId, fields },
        ],
      };
    },
  };
}

/** A stored job rendered again from its printer and subjects as they are now, for a resend. */
async function rebuildLabelJob(
  tx: AppDatabase,
  jobId: string,
  options: PrintFlowOptions,
): Promise<LabelJob> {
  const found = await findPrintJob(tx, { branchId: options.branchId, jobId });
  if (found === null) {
    throw new Error(`Print job ${jobId} is not in branch ${options.branchId}.`);
  }
  const stored = storedJobSchema.parse(found);
  const subjects = stored.labels.map((label) => ({ kind: label.subjectKind, id: label.subjectId }));
  return prepareLabelJob(tx, { ...stored, subjects }, options);
}

/**
 * Sends through the host's guarded sender. A send the sender refused before connecting wrote
 * nothing: it is recorded as `failed` and answered with the sender's reason.
 */
async function sendJob(
  job: LabelJob,
  options: PrintFlowOptions,
): Promise<{ outcome: SendOutcome; refused: PrintRefusedError | null }> {
  try {
    return {
      outcome: await options.ports.sender.send({ host: job.printer.host, zpl: job.zpl }),
      refused: null,
    };
  } catch (error) {
    if (error instanceof PrintRefusedError) {
      return { outcome: 'failed', refused: error };
    }
    throw error;
  }
}

function refusalOfSender(refused: PrintRefusedError, host: string): LabellingRefusal {
  if (refused.code === 'printing_not_configured') {
    return new LabellingRefusal(labellingErrors.printingNotConfigured, 'printerId', host);
  }
  if (refused.code === 'printer_address_not_allowed') {
    return new LabellingRefusal(labellingErrors.printerAddressNotAllowed, 'printerId', host);
  }
  return new LabellingRefusal(printFlowErrors.printJobTooLarge, 'subjects', refused.message);
}

/** ADR-0033 D4: `failed` printed nothing, so the print is refused; `sent` and `unknown` count as printed. */
function answerOf(stored: StoredPrint, outcome: SendOutcome): PrintAnswer {
  if (outcome === 'failed') {
    throw new LabellingRefusal(labellingErrors.printerUnreachable, 'printerId', stored.printerId);
  }
  const { commandId, jobId, labelCount, codes } = stored;
  return { ['data']: { commandId, jobId, outcome, labelCount, codes } };
}

/** A retry answers only at the branch that printed: the receipt is the tenant's, not the branch's. */
function assertSameBranch(stored: StoredPrint, branchId: string): void {
  if (stored.branchId !== branchId) {
    throw new AuthError(
      AuthErrorCode.outsideScope,
      `Print job ${stored.jobId} was printed at another branch than ${branchId}.`,
    );
  }
}

/**
 * Appends this send's outcome. When a retry of the same command sent at the same moment and
 * recorded a different outcome first, the id conflicts; the job then keeps that one stored outcome.
 */
async function recordOutcome(
  caller: WriteCaller,
  flow: { options: PrintFlowOptions; permission: string },
  send: { stored: StoredPrint; outcome: SendOutcome },
): Promise<SendOutcome> {
  const { jobId, commandId } = send.stored;
  const body = {
    commandId: deriveCommandId(commandId, OUTCOME_PURPOSE),
    jobId,
    outcome: send.outcome,
  };
  const command = recordOutcomeCommand(flow.options, flow.permission);
  try {
    return (await executeCommand(caller, command, body)).data.outcome;
  } catch (error) {
    if (!(error instanceof WriteError) || error.code !== WriteErrorCode.idempotencyConflict) {
      throw error;
    }
    const stored = await withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
      findLatestOutcome(tx, jobId),
    );
    if (stored === null) {
      throw error;
    }
    return z.enum(printOutcomes).parse(stored);
  }
}

/** The job's recorded outcome, or else the job to send: the one just rendered, or rebuilt on a retry. */
async function recordedOrToSend(
  tx: AppDatabase,
  target: { jobId: string; rendered: LabelJob | undefined },
  options: PrintFlowOptions,
): Promise<{ recorded: SendOutcome } | { job: LabelJob }> {
  const recorded = await findLatestOutcome(tx, target.jobId);
  if (recorded !== null) {
    return { recorded: z.enum(printOutcomes).parse(recorded) };
  }
  return { job: target.rendered ?? (await rebuildLabelJob(tx, target.jobId, options)) };
}

/**
 * The flow both prints share. `buildCommand` makes the first, checked write and hands the rendered
 * job to `keep`; the send then runs after commit, and its outcome is appended in a second write
 * under `permission`. A retry with the same `commandId` returns the stored answer, and sends once
 * when the job has no outcome yet (the server stopped between commit and send).
 */
export async function executePrint<Input>(
  caller: WriteCaller,
  flow: {
    options: PrintFlowOptions;
    permission: string;
    buildCommand: (
      keep: (jobId: string, job: LabelJob) => void,
    ) => CommandDefinition<Input, StoredPrint>;
  },
  body: unknown,
): Promise<PrintAnswer> {
  const { options } = flow;
  const fresh: { jobId?: string; job?: LabelJob } = {};
  const command = flow.buildCommand((jobId, job) => {
    fresh.jobId = jobId;
    fresh.job = job;
  });
  const { data: stored } = await executeCommand(caller, command, body);
  assertSameBranch(stored, options.branchId);
  const rendered = fresh.jobId === stored.jobId ? fresh.job : undefined;
  const next = await withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    recordedOrToSend(tx, { jobId: stored.jobId, rendered }, options),
  );
  if ('recorded' in next) {
    return answerOf(stored, next.recorded);
  }
  const sent = await sendJob(next.job, options);
  const recorded = await recordOutcome(caller, flow, { stored, outcome: sent.outcome });
  if (sent.refused && recorded === 'failed') {
    throw refusalOfSender(sent.refused, next.job.printer.host);
  }
  return answerOf(stored, recorded);
}

/** The job a reprint repeats and why, as the pack's reason list names it. */
export interface ReprintLink {
  readonly ofJobId: string;
  readonly reasonCode: string;
}

/** Stores a checked job and its labels in the first transaction, with the audit row of the job. */
export async function storePrintJob(
  tx: AppDatabase,
  stored: {
    input: { commandId: string; kind: LabelKind; printerId: string; copies: number };
    job: LabelJob;
    branchId: string;
    stamp: WriteStamp;
    reprint?: ReprintLink;
  },
): Promise<{ result: StoredPrint; auditedRows: AuditedRow[] }> {
  const { input, job, branchId, stamp, reprint } = stored;
  const id = uuidv7();
  const labels = job.subjects.map((subject) => ({
    subjectKind: subject.kind,
    subjectId: subject.id,
    subjectCode: subject.code,
  }));
  const { commandId, kind, printerId, copies } = input;
  await insertPrintJob(tx, {
    job: {
      id,
      branchId,
      commandId,
      kind,
      printerId,
      copies,
      reprintOfJobId: reprint?.ofJobId,
      reasonCode: reprint?.reasonCode,
    },
    labels,
    stamp,
  });
  const reprintFields = reprint
    ? [
        { field: 'reprint_of_job_id', after: reprint.ofJobId },
        { field: 'reason_code', after: reprint.reasonCode },
      ]
    : [];
  const codes = labels.map((label) => label.subjectCode);
  const row: AuditedRow = {
    entity: 'print_job',
    entityId: id,
    action: 'insert',
    branchId,
    fields: [
      { field: 'kind', after: kind },
      { field: 'printer_id', after: printerId },
      { field: 'copies', after: copies },
      { field: 'label_count', after: codes.length },
      ...reprintFields,
    ],
  };
  return {
    result: { commandId, jobId: id, printerId, branchId, labelCount: codes.length, codes },
    auditedRows: [row],
  };
}
