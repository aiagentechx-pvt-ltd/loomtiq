import {
  dispositionMessages,
  qualityDecisionErrors,
  type DecideDispositionInput,
  type ReceivingFindings,
  type WorklistRow,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { MemoryQualityReadApi } from './memory-quality-read-api';
import {
  decidedRequestSample,
  readyRequestFindingsSample,
  readyRequestSample,
} from './quality-decision-sample';
import type { DecisionOutcome, QualityDecisionApi } from './quality-read-api';

const STALE_VERSION = { code: 'WRITE-003', message: 'Your save was not applied.' } as const;
const NOT_FOUND = { code: 'WRITE-002', message: 'The record was not found.' } as const;

/** In-memory requests and decisions, for the screen tests and for building before the backend exists. */
export class MemoryQualityApi extends MemoryQualityReadApi implements QualityDecisionApi {
  private readonly requests: Map<string, WorklistRow>;
  private readonly decisions = new Map<string, DecisionOutcome>();

  constructor(sample: readonly WorklistRow[] = [readyRequestSample, decidedRequestSample]) {
    super(sample);
    this.requests = new Map(sample.map((row) => [row.requestId, row]));
  }

  request(requestId: string): Promise<WorklistRow | null> {
    return Promise.resolve(this.requests.get(requestId) ?? null);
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
    const row = this.requests.get(command.requestId);
    if (!row) {
      return { ok: false, failure: NOT_FOUND };
    }
    if (row.version !== command.expectedRequestVersion) {
      return { ok: false, failure: STALE_VERSION };
    }
    if (row.state !== 'ready' && row.state !== 'awaiting_decision') {
      return { ok: false, failure: qualityDecisionErrors.requestNotReady };
    }
    if (command.action === 'reject' && command.reason === null) {
      return {
        ok: false,
        failure: { code: 'WRITE-001', message: dispositionMessages.rejectNeedsReason },
      };
    }
    this.requests.set(row.requestId, { ...row, state: 'decided', version: row.version + 1 });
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
