import {
  dispositionMessages,
  inspectMoreAction,
  receiptFailVerdict,
  qualityDecisionErrors,
  type DecideDispositionInput,
  type InspectMoreDecisionInput,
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
  DecisionCommand,
  DecisionFailure,
  DecisionOutcome,
  QualityDecisionApi,
  ReceiptRejectOutcome,
  ReceiptResultOutcome,
} from './quality-read-api';

const RELEASE_ACTIONS = ['release', 'partial_release'] as const;

/** A refusal shaped like the server's: the field message is the error's message, then the value. */
function receiptRefusal(
  error: { code: string; message: string },
  value: string,
  field = 'receipt',
): { ok: false; failure: DecisionFailure } {
  return {
    ok: false,
    failure: {
      ...error,
      fields: [{ field, message: `${error.message} ${value}` }],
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

  decide(command: DecisionCommand): Promise<DecisionOutcome> {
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

  private decideOnce(command: DecisionCommand): DecisionOutcome {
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
    return command.action === inspectMoreAction
      ? this.inspectMore(command, row)
      : this.decideOnStock(command, row);
  }

  /** Decides the request and makes the one that follows it, for the same lot. */
  private inspectMore(command: InspectMoreDecisionInput, row: WorklistRow): DecisionOutcome {
    const followUpRequestId = newCommandId();
    this.replaceRow({ ...row, state: 'decided', version: row.version + 1 });
    this.setRows([
      ...this.listRows(),
      {
        ...row,
        requestId: followUpRequestId,
        number: `${row.number}-2`,
        version: 1,
        state: 'ready',
      },
    ]);
    return {
      ok: true,
      result: {
        commandId: command.commandId,
        dispositionId: newCommandId(),
        version: 1,
        state: 'recorded',
        movementId: null,
        followUpRequestId,
      },
    };
  }

  private decideOnStock(command: DecideDispositionInput, row: WorklistRow): DecisionOutcome {
    if (command.action === 'release' && receiptFailed(row)) {
      return receiptRefusal(
        qualityDecisionErrors.receiptResultFailed,
        row.receipt?.id ?? '',
        'action',
      );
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
        followUpRequestId: null,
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

  /** A request of the anchor's receipt that already has a release or partial release. */
  private releasedRequestOf(anchor: WorklistRow): WorklistRow | undefined {
    return this.listRows().find((row) => {
      const action = this.decidedActions.get(row.requestId);
      return (
        sharesReceipt(anchor, row) &&
        action !== undefined &&
        RELEASE_ACTIONS.some((release) => release === action)
      );
    });
  }

  private recordReceiptOnce(command: RecordReceiptResultInput): ReceiptResultOutcome {
    const anchor = this.findReceiptAnchor(command.receipt);
    if (anchor === undefined) {
      return receiptRefusal(qualityDecisionErrors.receiptNotFound, command.receipt.id);
    }
    if (anchor.receiptResult !== undefined && anchor.receiptResult !== null) {
      return receiptRefusal(qualityDecisionErrors.receiptResultExists, command.receipt.id);
    }
    const released = this.releasedRequestOf(anchor);
    if (command.verdict === receiptFailVerdict && released !== undefined) {
      return receiptRefusal(qualityDecisionErrors.receiptAlreadyReleased, released.number);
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
      return receiptRefusal(qualityDecisionErrors.receiptNotFound, command.receipt.id);
    }
    const ofReceipt = this.listRows().filter((row) => sharesReceipt(anchor, row));
    const released = this.releasedRequestOf(anchor);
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
