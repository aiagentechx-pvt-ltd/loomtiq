import { labellingErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  LabelRenderError,
  renderZpl,
  type LabelRenderErrorCode,
  type LabelTemplate,
} from '@loomtiq/print';
import { isKindForSubject, type LabelKind } from '../domain/label-kind-rules';
import { chooseTemplate } from '../domain/template-choice';
import { lockPrinter, type PrinterRecord } from '../infra/printer-repository';
import type { LabellingPorts, LabelSubject, LabelSubjectRef } from './ports';
import { LabellingRefusal, printFlowErrors } from './refusal';

/** The active branch and the ports a print job is checked and rendered with. */
export interface LabelJobOptions {
  readonly branchId: string;
  readonly ports: Pick<LabellingPorts, 'labelSubjects' | 'labelTemplates'>;
}

/** A layout reads the subject's code under this field name. */
const CODE_FIELD = 'code';

export interface JobRequest {
  readonly printerId: string;
  readonly kind: LabelKind;
  readonly copies: number;
  readonly subjects: readonly LabelSubjectRef[];
}

/** A job that passed every check, rendered for its printer and ready to send. */
export interface LabelJob {
  readonly printer: PrinterRecord;
  readonly subjects: readonly LabelSubject[];
  readonly zpl: string;
}

/** Locked until commit, so two first prints on one printer cannot both pass the printed check. */
async function activePrinter(tx: AppDatabase, branchId: string, printerId: string) {
  const printer = await lockPrinter(tx, { branchId, printerId });
  if (printer === null) {
    throw new LabellingRefusal(labellingErrors.printerNotFound, 'printerId', printerId);
  }
  if (!printer.active) {
    throw new LabellingRefusal(labellingErrors.printerInactive, 'printerId', printer.name);
  }
  return printer;
}

/** Each subject asked for, as the owning module knows it at this branch, in the order asked. */
async function lookUpSubjects(
  tx: AppDatabase,
  request: { branchId: string; subjects: readonly LabelSubjectRef[] },
  options: LabelJobOptions,
): Promise<LabelSubject[]> {
  const found = await options.ports.labelSubjects(tx, request.branchId, request.subjects);
  return request.subjects.map((wanted) => {
    const subject = found.find(
      (candidate) =>
        candidate.kind === wanted.kind &&
        candidate.id.toLowerCase() === wanted.id.toLowerCase() &&
        candidate.branchId === request.branchId,
    );
    if (!subject) {
      throw new LabellingRefusal(labellingErrors.subjectNotFound, 'subjects', wanted.id);
    }
    return subject;
  });
}

function templateFor(
  subject: LabelSubject,
  job: { kind: LabelKind; printer: PrinterRecord },
  options: LabelJobOptions,
): LabelTemplate {
  const { printer } = job;
  const choice = chooseTemplate(
    options.ports.labelTemplates(),
    { kind: job.kind, handlingUnitTypeKey: subject.handlingUnitTypeKey },
    { widthMm: printer.labelWidthMm, heightMm: printer.labelHeightMm },
  );
  if ('template' in choice) {
    return choice.template;
  }
  if (choice.problem === 'missing') {
    throw new LabellingRefusal(labellingErrors.labelTemplateMissing, 'kind', job.kind);
  }
  const stock = `${printer.labelWidthMm} x ${printer.labelHeightMm} mm`;
  throw new LabellingRefusal(labellingErrors.labelTemplateSizeMismatch, 'printerId', stock);
}

const RENDER_REFUSALS: Record<
  LabelRenderErrorCode,
  ConstructorParameters<typeof LabellingRefusal>[0]
> = {
  value_not_encodable: labellingErrors.valueNotEncodable,
  symbol_too_wide: labellingErrors.valueDoesNotFit,
  value_missing: printFlowErrors.labelValueMissing,
};

/** One label in ZPL. Every value is escaped by the renderer, so data cannot add printer commands. */
function renderLabel(
  subject: LabelSubject,
  job: { kind: LabelKind; printer: PrinterRecord; copies: number },
  options: LabelJobOptions,
): string {
  const template = templateFor(subject, job, options);
  const values = { ...subject.values, [CODE_FIELD]: subject.code };
  try {
    return renderZpl(template, values, { dpi: job.printer.dpi, copies: job.copies });
  } catch (error) {
    if (!(error instanceof LabelRenderError)) {
      throw error;
    }
    const detail =
      error.code === 'value_missing' ? `${subject.code}: ${error.message}` : subject.code;
    throw new LabellingRefusal(RENDER_REFUSALS[error.code], 'subjects', detail);
  }
}

/** Every check of the flow's first step, then the job rendered: one port call for all subjects (R23). */
export async function prepareLabelJob(
  tx: AppDatabase,
  request: JobRequest,
  options: LabelJobOptions,
): Promise<LabelJob> {
  const { branchId } = options;
  const printer = await activePrinter(tx, branchId, request.printerId);
  const wrongKind = request.subjects.find(
    (subject) => !isKindForSubject(request.kind, subject.kind),
  );
  if (wrongKind) {
    const pair = `${request.kind} for ${wrongKind.kind}`;
    throw new LabellingRefusal(labellingErrors.kindNotForSubject, 'kind', pair);
  }
  const subjects = await lookUpSubjects(tx, { branchId, subjects: request.subjects }, options);
  const job = { kind: request.kind, printer, copies: request.copies };
  const zpl = subjects.map((subject) => renderLabel(subject, job, options)).join('');
  return { printer, subjects, zpl };
}
