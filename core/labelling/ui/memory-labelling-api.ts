import {
  labellingErrors,
  type NewPalletLabelsCommand,
  type PrintJobRow,
  type PrintLabelsCommand,
  type PrintResult,
  type Printer,
  type ReprintLabelsCommand,
  type SavePrinterCommand,
} from '@loomtiq/contracts';
import { memoryPage, newCommandId } from '@loomtiq/ui/form';
import type { LabellingApi, LabellingOutcome } from './labelling-api';

const SAMPLE_INSTANT = '2026-12-01T08:00:00.000Z';
const SAMPLE_PERSON = { id: '0191a0a0-0000-7000-8000-000000000f01', name: 'Sample Supervisor' };
const PAGE_SIZE = 50;
const NOT_FOUND = { code: labellingErrors.printerNotFound.code, message: 'Printer not found.' };
const STALE = { code: 'WRITE-004', message: 'The printer was changed by someone else.' };

export const samplePrinters: Printer[] = [
  {
    id: '0191a0a0-0000-7000-8000-0000000000a1',
    name: 'Goods-in 1',
    host: '192.168.1.20',
    dpi: 203,
    widthMm: 100,
    heightMm: 150,
    active: true,
    version: 1,
  },
  {
    id: '0191a0a0-0000-7000-8000-0000000000a2',
    name: 'Dispatch desk',
    host: '192.168.1.21',
    dpi: 300,
    widthMm: 100,
    heightMm: 60,
    active: false,
    version: 2,
  },
];

export interface MemoryLabellingOptions {
  printers?: readonly Printer[];
  jobs?: readonly PrintJobRow[];
  /** Every print is refused as if the printer did not answer. */
  printerUnreachable?: boolean;
}

function refusal<Result>(failure: { code: string; message: string }): LabellingOutcome<Result> {
  return { ok: false, failure };
}

/** In-memory labelling, for the screen tests and for building before the backend exists. */
export class MemoryLabellingApi implements LabellingApi {
  private printers: Printer[];
  private jobs: PrintJobRow[];
  private readonly printerUnreachable: boolean;
  private readonly results = new Map<string, PrintResult>();

  constructor(options: MemoryLabellingOptions = {}) {
    this.printers = [...(options.printers ?? samplePrinters)];
    this.jobs = [...(options.jobs ?? [])];
    this.printerUnreachable = options.printerUnreachable ?? false;
  }

  async listPrinters() {
    return [...this.printers];
  }

  async savePrinter(command: SavePrinterCommand) {
    const { printerId, expectedVersion, commandId, ...values } = command;
    const { labelWidthMm: widthMm, labelHeightMm: heightMm, ...rest } = values;
    const current = this.printers.find((printer) => printer.id === printerId);
    if (printerId !== null && current === undefined) {
      return refusal<Printer>(NOT_FOUND);
    }
    if (current !== undefined && current.version !== expectedVersion) {
      return refusal<Printer>(STALE);
    }
    const saved: Printer = {
      id: current?.id ?? commandId,
      version: (current?.version ?? 0) + 1,
      widthMm,
      heightMm,
      ...rest,
    };
    this.printers = [...this.printers.filter((printer) => printer.id !== saved.id), saved];
    return { ok: true as const, result: saved };
  }

  async listJobs({ pageToken }: { pageToken?: string }) {
    return memoryPage(this.jobs, pageToken, PAGE_SIZE);
  }

  async print(command: PrintLabelsCommand) {
    return this.send(command, null);
  }

  async reprint(command: ReprintLabelsCommand) {
    return this.send(command, command.reasonCode);
  }

  async newPalletLabels(command: NewPalletLabelsCommand) {
    return this.send(
      {
        ...command,
        kind: 'pallet',
        copies: 1,
        subjects: Array.from({ length: command.count }, () => ({
          kind: 'issued_code' as const,
          id: newCommandId(),
        })),
      },
      null,
    );
  }

  private send(
    command: PrintLabelsCommand,
    reprintReason: string | null,
  ): LabellingOutcome<PrintResult> {
    const earlier = this.results.get(command.commandId);
    if (earlier !== undefined) {
      return { ok: true, result: earlier };
    }
    const printer = this.printers.find((candidate) => candidate.id === command.printerId);
    if (printer === undefined) {
      return refusal(NOT_FOUND);
    }
    if (!printer.active) {
      return refusal(labellingErrors.printerInactive);
    }
    if (this.printerUnreachable) {
      return refusal(labellingErrors.printerUnreachable);
    }
    const result: PrintResult = {
      commandId: command.commandId,
      jobId: newCommandId(),
      outcome: 'sent',
      labelCount: command.subjects.length * command.copies,
      codes: [],
    };
    this.results.set(command.commandId, result);
    const rows = command.subjects.map((subject) => ({
      jobId: result.jobId,
      kind: command.kind,
      printerName: printer.name,
      subjectCode: subject.id,
      printedBy: SAMPLE_PERSON,
      printedAt: SAMPLE_INSTANT,
      reprintReason,
      reprintReasonLabel: reprintReason,
      outcome: result.outcome,
    }));
    this.jobs = [...rows, ...this.jobs];
    return { ok: true, result };
  }
}
