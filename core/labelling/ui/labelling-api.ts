import type {
  NewPalletLabelsCommand,
  PrintJobPage,
  PrintLabelsCommand,
  PrintResult,
  Printer,
  ReprintLabelsCommand,
  SavePrinterCommand,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type LabellingOutcome<Result> =
  { ok: true; result: Result } | { ok: false; failure: WriteFailureBody };

/** What a screen asks of a list of jobs: the page after `pageToken`, or the first page. */
export interface JobPageRequest {
  pageToken?: string;
}

/**
 * The labelling screens talk to this port. A refusal comes back as a failure with the server's
 * message. A read that fails, and a send that was not judged, throw.
 */
export interface LabellingApi {
  /** The printers of the active branch, switched off ones included. */
  listPrinters(): Promise<Printer[]>;
  /** Registers a printer, or changes one at the version read. */
  savePrinter(command: SavePrinterCommand): Promise<LabellingOutcome<Printer>>;
  listJobs(request: JobPageRequest): Promise<PrintJobPage>;
  print(command: PrintLabelsCommand): Promise<LabellingOutcome<PrintResult>>;
  reprint(command: ReprintLabelsCommand): Promise<LabellingOutcome<PrintResult>>;
  newPalletLabels(command: NewPalletLabelsCommand): Promise<LabellingOutcome<PrintResult>>;
}
