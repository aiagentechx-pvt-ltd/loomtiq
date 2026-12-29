import type {
  AssignInspectionRequestInput,
  DecideDispositionInput,
  DispositionResult,
  InspectMoreDecisionInput,
  InspectionAssignees,
  InspectionRequestResult,
  MoveToInspectionInput,
  MoveToInspectionResult,
  ReceiptRejected,
  ReceiptResultRecorded,
  RecordReceiptResultInput,
  QualityMeasures,
  ReceivingFindings,
  RejectReceiptInput,
  ReportPeriodQuery,
  WorklistPage,
  WorklistQuery,
  WorklistRow,
  WorklistSummary,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

/** The inspector worklist and the dashboard talk to this port. The HTTP client and the sample store both fit. */
export interface QualityReadApi {
  worklist(query: WorklistQuery): Promise<WorklistPage>;
  /** The figures above the board. A failed read throws. */
  worklistSummary(): Promise<WorklistSummary>;
  /** Null when the request is unknown. A failed read throws. */
  request(requestId: string): Promise<WorklistRow | null>;
  /** The branch's first-pass yield, beside the period before. A failed read throws. */
  measures(query: ReportPeriodQuery): Promise<QualityMeasures>;
  /** A refusal comes back as a failure with the server's message. A send that was not judged throws. */
  moveToInspection(command: MoveToInspectionInput): Promise<MoveOutcome>;
  /** The people a request of the branch can be given to. A failed read throws. */
  assignees(): Promise<InspectionAssignees>;
  /** A refusal comes back as a failure. A send that was not judged throws. */
  assign(command: AssignInspectionRequestInput): Promise<AssignOutcome>;
}

/** A decision on a request: on its stock, or to inspect further units of it first. */
export type DecisionCommand = DecideDispositionInput | InspectMoreDecisionInput;

/** A refused decision, as the server words it. */
export type DecisionFailure = Pick<WriteFailureBody, 'code' | 'message' | 'fields'>;

export type DecisionOutcome =
  { ok: true; result: DispositionResult } | { ok: false; failure: DecisionFailure };

export type MoveOutcome =
  { ok: true; result: MoveToInspectionResult } | { ok: false; failure: DecisionFailure };

export type AssignOutcome =
  { ok: true; result: InspectionRequestResult } | { ok: false; failure: DecisionFailure };

export type ReceiptResultOutcome =
  { ok: true; result: ReceiptResultRecorded } | { ok: false; failure: DecisionFailure };

export type ReceiptRejectOutcome =
  { ok: true; result: ReceiptRejected } | { ok: false; failure: DecisionFailure };

/** The disposition screen talks to this port: one request, and the release or reject decision. */
export interface QualityDecisionApi extends QualityReadApi {
  /** The packages of the lot that weighed outside tolerance at receiving. A failed read throws. */
  findings(requestId: string): Promise<ReceivingFindings>;
  /** A refusal comes back as a failure. A send that was not judged throws. */
  decide(command: DecisionCommand): Promise<DecisionOutcome>;
  recordReceiptResult(command: RecordReceiptResultInput): Promise<ReceiptResultOutcome>;
  rejectReceipt(command: RejectReceiptInput): Promise<ReceiptRejectOutcome>;
}
