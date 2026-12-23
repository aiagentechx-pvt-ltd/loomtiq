import {
  dispositionMessages,
  qualityDecisionErrors,
  receiptFailVerdict,
  type DecideDispositionInput,
  type ReceivingFindings,
  type RecordReceiptResultInput,
  type RejectReceiptInput,
  type WorklistRow,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { isDecisionNeeded } from './decision-header-facts';
import { MemoryQualityReadApi, NOT_FOUND, STALE_VERSION } from './memory-quality-read-api';
import { sharesReceipt } from './receipt-ref-key';
import {
  decidedRequestSample,
  readyRequestFindingsSample,
  readyRequestSample,
} from './quality-decision-sample';
import type {
  DecisionOutcome,
  QualityDecisionApi,
  ReceiptRejectOutcome,
  ReceiptResultOutcome,
} from './quality-read-api';

/** In-memory requests and decisions, for the screen tests and for building before the backend exists. */
export class MemoryQualityApi extends MemoryQualityReadApi implements QualityDecisionApi {
  private readonly decisions = new Map<string, DecisionOutcome>();
  private readonly receiptResults = new Map<string, ReceiptResultOutcome>();
  private readonly receiptRejections = new Map<string, ReceiptRejectOutcome>();

  constructor(sample: readonly WorklistRow[] = [readyRequestSample, decidedRequestSample]) {
    super(sample);
  }

  request(requestId: string): Promise<WorklistRow | null> {
    return Promise.resolve(this.findRow(requestId) ?? null);
  }

  findings(requestId: string): Promise<ReceivingFindings> {
    const isReady = requestId === readyRequestSample.requestId;
    return Promise.resolve(isReady ? readyRequestFindingsSample : { rows: [] });
  }

  recordReceiptResult(command: RecordReceiptResultInput): Promise<ReceiptResultOutcome> {
    const stored = this.receiptResults.get(command.commandId);
    if (stored) {
      return Promise.resolve(stored);
    }
    const outcome = this.recordReceiptOnce(command);
    if (outcome.ok) {
      this.receiptResults.set(command.commandId, outcome);
    }
    return Promise.resolve(outcome);
  }

  rejectReceipt(command: RejectReceiptInput): Promise<ReceiptRejectOutcome> {
    const stored = this.receiptRejections.get(command.commandId);
    if (stored) {
      return Promise.resolve(stored);
    }
    const outcome = this.rejectReceiptOnce(command);
    if (outcome.ok) {
      this.receiptRejections.set(command.commandId, outcome);
    }
    return Promise.resolve(outcome);
  }

  decide(command: DecideDispositionInput): Promise<DecisionOutcome> {
    const stored = this.decisions.get(command.commandId);
    if (stored) {
      return Promise.resolve(stored);
    }
    const outcome = this.decideOnce(command);
    if (outcome.ok) {
      this.decisions.set(command.commandId, outcome);
    }
    return Promise.resolve(outcome);
  }

  private decideOnce(command: DecideDispositionInput): DecisionOutcome {
    const row = this.findRow(command.requestId);
    if (!row) {
      return { ok: false, failure: NOT_FOUND };
    }
    if (row.version !== command.expectedRequestVersion) {
      return { ok: false, failure: STALE_VERSION };
    }
    if (row.state !== 'ready' && row.state !== 'awaiting_decision') {
      return { ok: false, failure: qualityDecisionErrors.requestNotReady };
    }
    if (
      command.action === 'release' &&
      row.receiptResult !== undefined &&
      row.receiptResult !== null &&
      row.receiptResult.verdict === receiptFailVerdict
    ) {
      return { ok: false, failure: qualityDecisionErrors.receiptResultFailed };
    }
    const rejects =
      command.action === 'reject' || command.unitActions.some(({ action }) => action === 'reject');
    if (rejects && command.reason === null) {
      return {
        ok: false,
        failure: { code: 'WRITE-001', message: dispositionMessages.rejectNeedsReason },
      };
    }
    this.replaceRow({ ...row, state: 'decided', version: row.version + 1 });
    return {
      ok: true,
      result: {
        commandId: command.commandId,
        dispositionId: newCommandId(),
        version: 1,
        state: 'posted',
        movementId: newCommandId(),
      },
    };
  }

  private findReceiptAnchor(receipt: RecordReceiptResultInput['receipt']): WorklistRow | undefined {
    return this.rows.find(
      (row) =>
        row.receipt !== undefined &&
        row.receipt.module === receipt.module &&
        row.receipt.type === receipt.type &&
        row.receipt.id === receipt.id,
    );
  }

  private recordReceiptOnce(command: RecordReceiptResultInput): ReceiptResultOutcome {
    const anchor = this.findReceiptAnchor(command.receipt);
    if (anchor === undefined) {
      return { ok: false, failure: qualityDecisionErrors.receiptNotFound };
    }
    if (anchor.receiptResult !== undefined && anchor.receiptResult !== null) {
      return { ok: false, failure: qualityDecisionErrors.receiptResultExists };
    }
    const recorded = {
      verdict: command.verdict,
      reasonCode: command.reasonCode,
      recordedAt: new Date().toISOString(),
      recordedBy: 'Inspector A',
    };
    this.rows = this.rows.map((row) =>
      row.receipt !== undefined && sharesReceipt(anchor, row)
        ? { ...row, receiptResult: recorded }
        : row,
    );
    return {
      ok: true,
      result: {
        commandId: command.commandId,
        receiptResultId: newCommandId(),
        verdict: command.verdict,
      },
    };
  }

  private rejectReceiptOnce(command: RejectReceiptInput): ReceiptRejectOutcome {
    const anchor = this.findReceiptAnchor(command.receipt);
    if (anchor === undefined) {
      return { ok: false, failure: qualityDecisionErrors.receiptNotFound };
    }
    const peers = this.rows.filter(
      (row) => sharesReceipt(anchor, row) && isDecisionNeeded(row.state),
    );
    if (peers.length === 0) {
      return { ok: false, failure: qualityDecisionErrors.receiptNothingToReject };
    }
    const rejected = peers.map((row) => {
      const decided = { ...row, state: 'decided' as const, version: row.version + 1 };
      this.replaceRow(decided);
      return {
        requestId: row.requestId,
        dispositionId: newCommandId(),
        movementId: newCommandId(),
      };
    });
    return {
      ok: true,
      result: { commandId: command.commandId, rejected, skipped: [] },
    };
  }
}
