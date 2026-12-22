import {
  dispositionMessages,
  qualityDecisionErrors,
  type DecideDispositionInput,
  type ReceivingFindings,
  type WorklistRow,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { MemoryQualityReadApi, NOT_FOUND, STALE_VERSION } from './memory-quality-read-api';
import {
  decidedRequestSample,
  readyRequestFindingsSample,
  readyRequestSample,
} from './quality-decision-sample';
import type { DecisionOutcome, QualityDecisionApi } from './quality-read-api';

/** In-memory requests and decisions, for the screen tests and for building before the backend exists. */
export class MemoryQualityApi extends MemoryQualityReadApi implements QualityDecisionApi {
  private readonly decisions = new Map<string, DecisionOutcome>();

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
}
