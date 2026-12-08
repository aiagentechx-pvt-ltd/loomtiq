import type {
  GateVisit,
  GateVisitResult,
  OnSiteVisits,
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
  onSite(): Promise<OnSiteVisits>;
  visit(gateVisitId: string): Promise<GateVisit | null>;
  recordGateIn(command: RecordGateInInput): Promise<GateWriteResult>;
  recordGateOut(command: RecordGateOutInput): Promise<GateWriteResult>;
}
