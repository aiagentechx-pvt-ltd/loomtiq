import { permissionKey } from '@loomtiq/auth';
import { newPalletLabelsCommandSchema, type NewPalletLabelsCommand } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import { printSave } from '../domain/permissions';
import { withIssuedCodes } from './issued-code-subjects';
import { prepareLabelJob, type LabelJob } from './label-job';
import type { LabellingPorts, LabelSubject, LabelSubjects } from './ports';
import {
  executePrint,
  storedPrintSchema,
  storePrintJob,
  type PrintAnswer,
  type PrintFlowOptions,
  type StoredPrint,
} from './print-flow';
import { assertBranchInScope } from './save-printer';

/** What the command factory closes over: the request's branch and the host's ports, never body fields. */
export interface PrintNewPalletLabelsOptions extends PrintFlowOptions {
  readonly ports: PrintFlowOptions['ports'] & Pick<LabellingPorts, 'issueCodes'>;
}

const PRINT = permissionKey(printSave);

/** A new pallet label is one copy of the pallet layout, which holds the code only (ADR-0033 Q5). */
const PALLET_KIND = 'pallet';
const PALLET_SERIES = 'pallet';
const COPIES = 1;

/**
 * Issues the codes, then checks and stores the job and its labels in the same transaction, so a
 * refusal anywhere, including a company with no pallet series, gives the numbers back. The labels
 * are `issued_code` rows with an id of their own, which is what a reprint names.
 */
function printNewPalletLabelsCommand(
  options: PrintNewPalletLabelsOptions,
  keep: (jobId: string, job: LabelJob) => void,
): CommandDefinition<NewPalletLabelsCommand, StoredPrint> {
  return {
    module: 'labelling',
    name: 'print_new_pallet_labels',
    permission: { kind: 'catalogue', key: PRINT },
    schema: newPalletLabelsCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: storedPrintSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      const { branchId } = options;
      assertBranchInScope(scope, branchId);
      const codes = await options.ports.issueCodes.issue(
        tx,
        { branchId, series: PALLET_SERIES },
        input.count,
      );
      if (codes.length !== input.count) {
        throw new Error(`The pallet series gave ${codes.length} codes for ${input.count} labels.`);
      }
      const subjects = codes.map((code): LabelSubject => ({
        kind: 'issued_code',
        id: uuidv7(),
        branchId,
        code,
        handlingUnitTypeKey: null,
        values: {},
      }));
      const justIssued: LabelSubjects = async () => subjects;
      const job = await prepareLabelJob(
        tx,
        { printerId: input.printerId, kind: PALLET_KIND, copies: COPIES, subjects },
        { branchId, ports: { ...options.ports, labelSubjects: justIssued } },
      );
      const stored = await storePrintJob(tx, {
        input: {
          commandId: input.commandId,
          kind: PALLET_KIND,
          printerId: input.printerId,
          copies: COPIES,
        },
        job,
        branchId,
        stamp,
      });
      keep(stored.result.jobId, job);
      return stored;
    },
  };
}

/**
 * PRT-08: issues new pallet codes and prints them. The flow after the first write is the first
 * print's (the printer row lock, the guarded sender, the outcome rules). A failed send leaves the
 * codes issued and recorded, so they can be reprinted; the series is not gapless for printed labels.
 * A retry with the same `commandId` returns the same codes and issues nothing.
 */
export function printNewPalletLabels(
  caller: WriteCaller,
  options: PrintNewPalletLabelsOptions,
  body: unknown,
): Promise<PrintAnswer> {
  const buildCommand = (keep: (jobId: string, job: LabelJob) => void) =>
    printNewPalletLabelsCommand(options, keep);
  const flowOptions = { ...options, ports: withIssuedCodes(options.ports) };
  return executePrint(caller, { options: flowOptions, permission: PRINT, buildCommand }, body);
}
