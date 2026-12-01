import type {
  DecideDispositionInput,
  DispositionResult,
  WorklistPage,
  WorklistQuery,
  WorklistRow,
} from '@loomtiq/contracts';

/** The inspector worklist talks to this port. The HTTP client and the sample store both fit. */
export interface QualityReadApi {
  worklist(query: WorklistQuery): Promise<WorklistPage>;
}

/** A refused decision, as the server words it. */
export interface DecisionFailure {
  code: string;
  message: string;
}

export type DecisionOutcome =
  { ok: true; result: DispositionResult } | { ok: false; failure: DecisionFailure };

/** The disposition screen talks to this port: one request, and the release or reject decision. */
export interface QualityDecisionApi extends QualityReadApi {
  /** Null when the request is unknown. A failed read throws. */
  request(requestId: string): Promise<WorklistRow | null>;
  decide(command: DecideDispositionInput): Promise<DecisionOutcome>;
}
