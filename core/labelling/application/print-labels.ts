import { permissionKey } from '@loomtiq/auth';
import {
  labellingErrors,
  printLabelsCommandSchema,
  type PrintLabelsCommand,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import type { LabelKind } from '../domain/label-kind-rules';
import { printSave } from '../domain/permissions';
import { findPrintedLabels } from '../infra/print-job-repository';
import { prepareLabelJob, type LabelJob } from './label-job';
import {
  executePrint,
  storedPrintSchema,
  storePrintJob,
  type PrintAnswer,
  type PrintFlowOptions,
  type StoredPrint,
} from './print-flow';
import type { LabelSubject } from './ports';
import { LabellingRefusal } from './refusal';
import { assertBranchInScope } from './save-printer';

/** What the command factory closes over: the request's branch and the host's ports, never body fields. */
export type PrintLabelsOptions = PrintFlowOptions;

const PRINT = permissionKey(printSave);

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
      const stored = await storePrintJob(tx, { input, job, branchId, stamp });
      keep(stored.result.jobId, job);
      return stored;
    },
  };
}

/**
 * PRT-06: prints first-time labels. The job and its labels are committed before anything is sent;
 * the send's outcome is appended in a second write. A retry with the same `commandId` returns the
 * stored answer, and sends once when the job has no outcome yet (the server stopped between commit
 * and send). A resend can print a duplicate label, which costs paper only.
 */
export function printLabels(
  caller: WriteCaller,
  options: PrintLabelsOptions,
  body: unknown,
): Promise<PrintAnswer> {
  const buildCommand = (keep: (jobId: string, job: LabelJob) => void) =>
    printLabelsCommand(options, keep);
  return executePrint(caller, { options, permission: PRINT, buildCommand }, body);
}
