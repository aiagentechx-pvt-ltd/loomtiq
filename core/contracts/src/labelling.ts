import { z } from 'zod';
import { shortText } from './gate-visit';
import { commandId, linesOf } from './inventory-commands';
import { pageSize, pageToken } from './inventory-read';
import { id, person } from './purchasing-refs';

/**
 * What a label is for. The pack has a template per kind and handling-unit type, so one kind of unit
 * label serves every unit type. `unit_end` is the small label on the end of a unit.
 */
export const labelKinds = ['unit_face', 'unit_end', 'pallet', 'bin'] as const;
export const labelSubjectKinds = [
  'handling_unit',
  'declared_package',
  'place',
  'issued_code',
] as const;
export const printOutcomes = ['sent', 'failed', 'unknown'] as const;
export const printerResolutions = [203, 300, 600] as const;

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const labellingPaths = {
  printers: '/v1/labelling/printers',
  print: '/v1/labelling/print',
  reprint: '/v1/labelling/reprint',
  newPalletLabels: '/v1/labelling/new-pallet-labels',
  jobs: '/v1/labelling/jobs',
  reprintReasons: '/v1/labelling/reprint-reasons',
} as const;

export const labellingLimits = {
  labelsPerJobMax: 50,
  copiesMax: 5,
  nameLengthMax: 80,
  /** ADR-0033 D3: the port is fixed, never a parameter. */
  printerPort: 9100,
  reasonCodeLength: 40,
} as const;

export const labellingMessages = {
  hostNotIpv4: 'A printer address is four numbers from 0 to 255, such as 192.168.1.20.',
  reasonCode: 'A reason code uses lower-case letters, digits and underscores, up to 40 characters.',
  subjectRepeated: 'A label subject is listed twice.',
} as const;

export const labellingErrors = {
  printerNotFound: { code: 'printer_not_found', message: 'This printer does not exist.' },
  printerInactive: {
    code: 'printer_inactive',
    message: 'This printer is switched off. Choose another printer or switch it on.',
  },
  printerAddressNotAllowed: {
    code: 'printer_address_not_allowed',
    message: 'This printer address is not in a network this site allows for printing.',
  },
  printingNotConfigured: {
    code: 'printing_not_configured',
    message: 'Printing is not set up for this site. Ask the administrator.',
  },
  printerUnreachable: {
    code: 'printer_unreachable',
    message: 'The printer did not answer. Check that it is on and on the network.',
  },
  alreadyPrinted: {
    code: 'already_printed',
    message: 'This label was printed before. Reprint it with a reason.',
  },
  nothingToReprint: {
    code: 'nothing_to_reprint',
    message: 'This label was never printed, so there is nothing to reprint. Print it instead.',
  },
  reprintReasonRequired: {
    code: 'reprint_reason_required',
    message: 'A reprint needs a reason.',
  },
  reprintReasonUnknown: {
    code: 'reprint_reason_unknown',
    message: 'This reprint reason is not in the list.',
  },
  subjectNotFound: {
    code: 'subject_not_found',
    message: 'The unit, package, place or code to print was not found.',
  },
  kindNotForSubject: {
    code: 'kind_not_for_subject',
    message: 'This kind of label cannot be printed for that subject.',
  },
  labelTemplateMissing: {
    code: 'label_template_missing',
    message: 'No label layout is set up for this kind of label.',
  },
  labelTemplateSizeMismatch: {
    code: 'label_template_size_mismatch',
    message: 'The label layout and the printer label size differ by more than 1 mm.',
  },
  valueNotEncodable: {
    code: 'value_not_encodable',
    message: 'A value on the label cannot be written as a barcode.',
  },
  valueDoesNotFit: {
    code: 'value_does_not_fit',
    message: 'A value is too long for its barcode on this label.',
  },
} as const;

export const savePrinterCommandSchema = z.object({
  commandId,
  printerId: id.nullable(),
  expectedVersion: z.number().int().min(1).nullable(),
  name: shortText(labellingLimits.nameLengthMax),
  host: z.ipv4(labellingMessages.hostNotIpv4),
  dpi: z.literal(printerResolutions),
  labelWidthMm: z.number().int().min(20).max(120),
  labelHeightMm: z.number().int().min(10).max(200),
  active: z.boolean(),
});

const subjectSchema = z.object({ kind: z.enum(labelSubjectKinds), id });

const subjectsAreDistinct = (command: { subjects: { kind: string; id: string }[] }) =>
  new Set(command.subjects.map((subject) => `${subject.kind}:${subject.id.toLowerCase()}`)).size ===
  command.subjects.length;

const printLabelsFieldsSchema = z.object({
  commandId,
  printerId: id,
  kind: z.enum(labelKinds),
  copies: z.number().int().min(1).max(labellingLimits.copiesMax).default(1),
  subjects: linesOf(subjectSchema).max(labellingLimits.labelsPerJobMax),
});

export const printLabelsCommandSchema = printLabelsFieldsSchema.refine(subjectsAreDistinct, {
  message: labellingMessages.subjectRepeated,
  path: ['subjects'],
});

export const reprintLabelsCommandSchema = printLabelsFieldsSchema
  .extend({
    reasonCode: z
      .string()
      .regex(
        new RegExp(`^[a-z0-9_]{1,${labellingLimits.reasonCodeLength}}$`),
        labellingMessages.reasonCode,
      ),
  })
  .refine(subjectsAreDistinct, {
    message: labellingMessages.subjectRepeated,
    path: ['subjects'],
  });

export const newPalletLabelsCommandSchema = z.object({
  commandId,
  printerId: id,
  count: z.number().int().min(1).max(labellingLimits.labelsPerJobMax),
});

export const printResultSchema = z.object({
  commandId,
  jobId: id,
  outcome: z.enum(printOutcomes),
  labelCount: z.number().int().min(0),
  codes: z.array(z.string()),
});

export const printerSchema = z.object({
  id,
  name: z.string(),
  host: z.string(),
  dpi: z.literal(printerResolutions),
  widthMm: z.number().int(),
  heightMm: z.number().int(),
  active: z.boolean(),
  version: z.number().int().min(1),
});

/**
 * One reason from the pack's list: the code a reprint carries, the key of its words, and the English
 * words the server resolved (the code itself when the host gave none).
 */
export const reprintReasonSchema = z.object({
  code: z.string(),
  messageKey: z.string(),
  label: z.string(),
});

export const printJobsQuerySchema = z.object({
  pageSize,
  pageToken: pageToken.optional(),
});

/** One printed label: a job of ten labels gives ten rows. */
export const printJobRowSchema = z.object({
  jobId: id,
  kind: z.enum(labelKinds),
  printerName: z.string(),
  subjectCode: z.string(),
  printedBy: person,
  printedAt: z.iso.datetime(),
  reprintReason: z.string().nullable(),
  /** The English words of the reason as the server resolved them, or its code when there are none. */
  reprintReasonLabel: z.string().nullable(),
  outcome: z.enum(printOutcomes),
});

export const printJobPageSchema = z.object({
  rows: z.array(printJobRowSchema),
  nextPageToken: z.string().nullable(),
});

export type SavePrinterCommand = z.infer<typeof savePrinterCommandSchema>;
export type PrintLabelsCommand = z.infer<typeof printLabelsCommandSchema>;
export type ReprintLabelsCommand = z.infer<typeof reprintLabelsCommandSchema>;
export type NewPalletLabelsCommand = z.infer<typeof newPalletLabelsCommandSchema>;
export type PrintResult = z.infer<typeof printResultSchema>;
export type Printer = z.infer<typeof printerSchema>;
export type ReprintReason = z.infer<typeof reprintReasonSchema>;
export type PrintJobsQuery = z.infer<typeof printJobsQuerySchema>;
export type PrintJobRow = z.infer<typeof printJobRowSchema>;
export type PrintJobPage = z.infer<typeof printJobPageSchema>;
