import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  labelKinds,
  labelSubjectKinds,
  labellingErrors,
  printLabelsCommandSchema,
  printOutcomes,
  printResultSchema,
  type PrintLabelsCommand,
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
  type WriteCaller,
} from '@loomtiq/write';
import { z } from 'zod';
import type { LabelKind } from '../domain/label-kind-rules';
import { printSave } from '../domain/permissions';
import {
  findLatestOutcome,
  findPrintedLabels,
  findPrintJob,
  insertPrintJob,
  insertPrintOutcome,
} from '../infra/print-job-repository';
import { prepareLabelJob, type LabelJob } from './label-job';
import type { LabellingPorts, LabelSubject } from './ports';
import { LabellingRefusal, printFlowErrors } from './refusal';
import { assertBranchInScope } from './save-printer';

/** What the command factory closes over: the request's branch and the host's ports, never body fields. */
export interface PrintLabelsOptions {
  readonly branchId: string;
  readonly ports: Pick<LabellingPorts, 'labelSubjects' | 'labelTemplates' | 'sender'>;
}

const PRINT = permissionKey(printSave);
const OUTCOME_PURPOSE = 'print-outcome';

/** The first transaction's result, kept in the receipt: the job and its branch, before it is sent. */
const storedPrintSchema = printResultSchema
  .omit({ outcome: true })
  .extend({ printerId: z.uuid(), branchId: z.uuid() });
type StoredPrint = z.infer<typeof storedPrintSchema>;

const outcomeCommandSchema = z.object({
  commandId: z.uuid(),
  jobId: z.uuid(),
  outcome: z.enum(printOutcomes),
});
type OutcomeCommand = z.infer<typeof outcomeCommandSchema>;
const outcomeResultSchema = z.object({ outcome: z.enum(printOutcomes) });

/** The route's success envelope, as `executeCommand` gives it. */
type PrintAnswer = Record<'data', PrintResult>;

/** A stored job's words, checked against the contract lists so a resend renders what was asked. */
const storedJobSchema = z.object({
  printerId: z.uuid(),
  kind: z.enum(labelKinds),
  copies: z.number().int(),
  labels: z.array(z.object({ subjectKind: z.enum(labelSubjectKinds), subjectId: z.uuid() })),
});

/** A first print only: a label of this kind printed before needs a reprint with a reason. */
async function assertNeverPrinted(
  tx: AppDatabase,
  request: { branchId: string; kind: LabelKind; subjects: readonly LabelSubject[] },
): Promise<void> {
  const printed = await findPrintedLabels(tx, {
    branchId: request.branchId,
    kind: request.kind,
    subjectIds: request.subjects.map((subject) => subject.id),
  });
  const codes = request.subjects
    .filter((subject) =>
      printed.some((label) => label.subjectKind === subject.kind && label.subjectId === subject.id),
    )
    .map((subject) => subject.code);
  if (codes.length > 0) {
    throw new LabellingRefusal(labellingErrors.alreadyPrinted, 'subjects', codes.join(', '));
  }
}

function auditedJob(job: { id: string; branchId: string }, input: PrintLabelsCommand): AuditedRow {
  return {
    entity: 'print_job',
    entityId: job.id,
    action: 'insert',
    branchId: job.branchId,
    fields: [
      { field: 'kind', after: input.kind },
      { field: 'printer_id', after: input.printerId },
      { field: 'copies', after: input.copies },
      { field: 'label_count', after: input.subjects.length },
    ],
  };
}

/**
 * Checks and stores a first print and its labels in one transaction. The rendered job goes to
 * `keep` with its id, so the send after commit needs no second lookup; a replay calls neither.
 */
function printLabelsCommand(
  options: PrintLabelsOptions,
  keep: (jobId: string, job: LabelJob) => void,
): CommandDefinition<PrintLabelsCommand, StoredPrint> {
  return {
    module: 'labelling',
    name: 'print_labels',
    permission: { kind: 'catalogue', key: PRINT },
    schema: printLabelsCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: storedPrintSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      const { branchId } = options;
      assertBranchInScope(scope, branchId);
      const job = await prepareLabelJob(tx, input, options);
      await assertNeverPrinted(tx, { branchId, kind: input.kind, subjects: job.subjects });
      const id = uuidv7();
      const labels = job.subjects.map((subject) => ({
        subjectKind: subject.kind,
        subjectId: subject.id,
        subjectCode: subject.code,
      }));
      const { commandId, kind, printerId, copies } = input;
      await insertPrintJob(tx, {
        job: { id, branchId, commandId, kind, printerId, copies },
        labels,
        stamp,
      });
      keep(id, job);
      const codes = labels.map((label) => label.subjectCode);
      return {
        result: { commandId, jobId: id, printerId, branchId, labelCount: codes.length, codes },
        auditedRows: [auditedJob({ id, branchId }, input)],
      };
    },
  };
}

/** Appends one send attempt of a job: the flow's second, short write. */
function recordOutcomeCommand(
  options: PrintLabelsOptions,
): CommandDefinition<OutcomeCommand, z.infer<typeof outcomeResultSchema>> {
  return {
    module: 'labelling',
    name: 'record_print_outcome',
    permission: { kind: 'catalogue', key: PRINT },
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
  options: PrintLabelsOptions,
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
  options: PrintLabelsOptions,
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
  options: PrintLabelsOptions,
  send: { stored: StoredPrint; outcome: SendOutcome },
): Promise<SendOutcome> {
  const { jobId, commandId } = send.stored;
  const body = {
    commandId: deriveCommandId(commandId, OUTCOME_PURPOSE),
    jobId,
    outcome: send.outcome,
  };
  try {
    return (await executeCommand(caller, recordOutcomeCommand(options), body)).data.outcome;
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
  options: PrintLabelsOptions,
): Promise<{ recorded: SendOutcome } | { job: LabelJob }> {
  const recorded = await findLatestOutcome(tx, target.jobId);
  if (recorded !== null) {
    return { recorded: z.enum(printOutcomes).parse(recorded) };
  }
  return { job: target.rendered ?? (await rebuildLabelJob(tx, target.jobId, options)) };
}

/**
 * PRT-06: prints first-time labels. The job and its labels are committed before anything is sent;
 * the send's outcome is appended in a second write. A retry with the same `commandId` returns the
 * stored answer, and sends once when the job has no outcome yet (the server stopped between commit
 * and send). A resend can print a duplicate label, which costs paper only.
 */
export async function printLabels(
  caller: WriteCaller,
  options: PrintLabelsOptions,
  body: unknown,
): Promise<PrintAnswer> {
  const fresh: { jobId?: string; job?: LabelJob } = {};
  const command = printLabelsCommand(options, (jobId, job) => {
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
  const recorded = await recordOutcome(caller, options, { stored, outcome: sent.outcome });
  if (sent.refused && recorded === 'failed') {
    throw refusalOfSender(sent.refused, next.job.printer.host);
  }
  return answerOf(stored, recorded);
}
