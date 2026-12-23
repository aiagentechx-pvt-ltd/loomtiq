import type {
  GateVisit,
  GateVisitResult,
  OnSiteVisits,
  OnSiteVisitsQuery,
  RecordGateInInput,
  RecordGateOutInput,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type GateWriteResult =
  { ok: true; visit: GateVisitResult } | { ok: false; failure: WriteFailureBody };

/** Expected receipts the guard may attach to a new gate-in. The host loads them. */
export interface ExpectedReceiptChoice {
  expectedReceiptId: string;
  expectedReceiptNumber: string;
  supplier: { code: string; name: string };
}

/** The gate screen talks to this port. The HTTP client and the sample store both fit. */
export interface GateApi {
  /** One page of the visits on site, newest gate-in first. No query is the first page. */
  onSite(query?: OnSiteVisitsQuery): Promise<OnSiteVisits>;
  visit(gateVisitId: string): Promise<GateVisit | null>;
  /** Both commands throw when the server did not judge the command, so it can be sent again. */
  recordGateIn(command: RecordGateInInput): Promise<GateWriteResult>;
  recordGateOut(command: RecordGateOutInput): Promise<GateWriteResult>;
}
