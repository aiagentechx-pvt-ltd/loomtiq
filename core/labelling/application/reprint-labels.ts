import { permissionKey } from '@loomtiq/auth';
import {
  labellingErrors,
  reprintLabelsCommandSchema,
  type ReprintLabelsCommand,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import type { LabelKind } from '../domain/label-kind-rules';
import { reprintSave } from '../domain/permissions';
import { findPrintedJobIds } from '../infra/print-job-repository';
import { prepareLabelJob, type LabelJob } from './label-job';
import { withIssuedCodes } from './issued-code-subjects';
import type { LabellingPorts, LabelSubject } from './ports';
import {
  executePrint,
  storedPrintSchema,
  storePrintJob,
  type PrintAnswer,
  type PrintFlowOptions,
  type StoredPrint,
} from './print-flow';
import { LabellingRefusal } from './refusal';
import { assertBranchInScope } from './save-printer';

/** What the command factory closes over: the request's branch and the host's ports, never body fields. */
export interface ReprintLabelsOptions extends PrintFlowOptions {
  readonly ports: PrintFlowOptions['ports'] & Pick<LabellingPorts, 'reprintReasons'>;
}

const REPRINT = permissionKey(reprintSave);

function assertKnownReason(options: ReprintLabelsOptions, reasonCode: string): void {
  if (!options.ports.reprintReasons().some((reason) => reason.code === reasonCode)) {
    throw new LabellingRefusal(labellingErrors.reprintReasonUnknown, 'reasonCode', reasonCode);
  }
}

/**
 * The first print the labels repeat: the oldest job that printed any of the subjects. A subject
 * with no such job (never printed, or only failed) refuses the whole reprint, naming its code.
 * Same rule as a first print: a job with no outcome counts as printed.
 */
async function firstPrintOf(
  tx: AppDatabase,
  request: { branchId: string; kind: LabelKind; subjects: readonly LabelSubject[] },
): Promise<string> {
  const printed = await findPrintedJobIds(tx, {
    branchId: request.branchId,
    kind: request.kind,
    subjectIds: request.subjects.map((subject) => subject.id),
  });
  const unprinted = request.subjects
    .filter(
      (subject) =>
        !printed.some((row) => row.subjectKind === subject.kind && row.subjectId === subject.id),
    )
    .map((subject) => subject.code);
  const [first] = printed;
  if (unprinted.length > 0 || !first) {
    throw new LabellingRefusal(labellingErrors.nothingToReprint, 'subjects', unprinted.join(', '));
  }
  return first.jobId;
}

/**
 * Checks and stores a reprint and its labels in one transaction, linked to the first print and
 * carrying the reason. The rendered job goes to `keep`, as in a first print.
 */
function reprintLabelsCommand(
  options: ReprintLabelsOptions,
  keep: (jobId: string, job: LabelJob) => void,
): CommandDefinition<ReprintLabelsCommand, StoredPrint> {
  return {
    module: 'labelling',
    name: 'reprint_labels',
    permission: { kind: 'catalogue', key: REPRINT },
    schema: reprintLabelsCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: storedPrintSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      const { branchId } = options;
      assertBranchInScope(scope, branchId);
      assertKnownReason(options, input.reasonCode);
      const job = await prepareLabelJob(tx, input, options);
      const ofJobId = await firstPrintOf(tx, {
        branchId,
        kind: input.kind,
        subjects: job.subjects,
      });
      const reprint = { ofJobId, reasonCode: input.reasonCode };
      const stored = await storePrintJob(tx, { input, job, branchId, stamp, reprint });
      keep(stored.result.jobId, job);
      return stored;
    },
  };
}

/**
 * PRT-07: prints labels again. An issued code is read from the print log, not from the subjects
 * port. Same flow as a first print (the printer row lock, the guarded sender, the outcome rules),
 * but every subject must have been printed before, the reason must be in the pack's list, and the
 * job is stored as a reprint of the first print. The outcome is appended under the reprint
 * permission, so a supervisor needs no print permission.
 */
export function reprintLabels(
  caller: WriteCaller,
  options: ReprintLabelsOptions,
  body: unknown,
): Promise<PrintAnswer> {
  const flowOptions = { ...options, ports: withIssuedCodes(options.ports) };
  const buildCommand = (keep: (jobId: string, job: LabelJob) => void) =>
    reprintLabelsCommand(flowOptions, keep);
  return executePrint(caller, { options: flowOptions, permission: REPRINT, buildCommand }, body);
}
