import {
  dispositionMessages,
  qualityDecisionErrors,
  type DecideDispositionInput,
  type ReceivingFindings,
  type RecordReceiptResultInput,
  type RejectReceiptInput,
  type WorklistRow,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { isDecisionNeeded } from './decision-header-facts';
import { MemoryQualityReadApi, NOT_FOUND, STALE_VERSION } from './memory-quality-read-api';
import { receiptFailed } from './receipt-failed';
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

const RELEASE_ACTIONS = ['release', 'partial_release'] as const;

function receiptRefusal(
  error: { code: string; message: string },
  value: string,
): ReceiptRejectOutcome {
  return {
    ok: false,
    failure: {
      ...error,
      fields: [{ field: 'receipt', message: `${error.message} ${value}` }],
    },
  };
}

/** In-memory requests and decisions, for the screen tests and for building before the backend exists. */
export class MemoryQualityApi extends MemoryQualityReadApi implements QualityDecisionApi {
  private readonly decisions = new Map<string, DecisionOutcome>();
  private readonly receiptResults = new Map<string, ReceiptResultOutcome>();
  private readonly receiptRejections = new Map<string, ReceiptRejectOutcome>();
  private readonly decidedActions = new Map<
    string,
    DecideDispositionInput['action'] | 'partial_release'
  >();

  constructor(sample: readonly WorklistRow[] = [readyRequestSample, decidedRequestSample]) {
    super(sample);
    for (const row of sample) {
      if (row.state === 'decided') {
        this.decidedActions.set(row.requestId, 'reject');
      }
    }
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
    if (command.action === 'release' && receiptFailed(row)) {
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
    const storedAction =
      command.unitActions.length > 0 &&
      command.unitActions.some(({ action }) => action !== command.action)
        ? 'partial_release'
        : command.action;
    this.decidedActions.set(row.requestId, storedAction);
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
    return this.listRows().find(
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
    this.setRows(
      this.listRows().map((row) =>
        row.receipt !== undefined && sharesReceipt(anchor, row)
          ? { ...row, receiptResult: recorded }
          : row,
      ),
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
    const ofReceipt = this.listRows().filter((row) => sharesReceipt(anchor, row));
    const released = ofReceipt.find((row) => {
      const action = this.decidedActions.get(row.requestId);
      return action !== undefined && RELEASE_ACTIONS.some((release) => release === action);
    });
    if (released !== undefined) {
      return receiptRefusal(qualityDecisionErrors.receiptAlreadyReleased, released.number);
    }
    const skipped = ofReceipt
      .filter((row) => row.state === 'decided' || row.state === 'cancelled')
      .map((row) => ({ requestId: row.requestId, number: row.number }));
    const toDecide = ofReceipt.filter(
      (row) => row.state !== 'decided' && row.state !== 'cancelled',
    );
    const blocker = toDecide.find((row) => !isDecisionNeeded(row.state));
    if (blocker !== undefined) {
      return receiptRefusal(qualityDecisionErrors.requestNotReady, blocker.number);
    }
    if (toDecide.length === 0) {
      return receiptRefusal(qualityDecisionErrors.receiptNothingToReject, command.receipt.id);
    }
    const rejected = toDecide.map((row) => {
      this.decidedActions.set(row.requestId, 'reject');
      this.replaceRow({ ...row, state: 'decided', version: row.version + 1 });
      return {
        requestId: row.requestId,
        dispositionId: newCommandId(),
        movementId: newCommandId(),
      };
    });
    return {
      ok: true,
      result: { commandId: command.commandId, rejected, skipped },
    };
  }
}
