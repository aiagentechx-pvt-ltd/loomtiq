import { qualityDecisionErrors, type DecideDispositionInput } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { lockOpenRequestsOfStock } from '../infra/adjusted-lot-queries';
import {
  findRequestsToDecide,
  findRequestToDecide,
  type RequestToDecide,
} from '../infra/disposition-repository';
import { findEarlierRounds, type EarlierRound } from '../infra/round-queries';
import { GOODS_RECEIPT_SOURCE } from '../infra/schema';

/** The state of a request whose own inspection is finished. */
export const INSPECTED_STATE = 'awaiting_decision';
const DECIDABLE_STATES = ['ready', INSPECTED_STATE];

type RequestToLoad = Pick<DecideDispositionInput, 'requestId' | 'expectedRequestVersion'>;

export function refuseField(field: string, message: string): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

export function conflict(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

function loadDecidable(found: RequestToDecide | null, input: RequestToLoad) {
  if (!found) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (found.version !== input.expectedRequestVersion) {
    throw conflict();
  }
  if (!DECIDABLE_STATES.includes(found.state)) {
    refuseField('requestId', qualityDecisionErrors.requestNotReady.message);
  }
  return found;
}

/**
 * The rounds of inspection before this request's own. A further round is decided only after its own
 * inspection, whose lot result covers every round: otherwise a failed lot could be released from its
 * follow-up at once. A request that follows nothing may be decided without an inspection.
 */
export async function loadEarlierRounds(
  tx: AppDatabase,
  request: RequestToDecide,
): Promise<readonly EarlierRound[]> {
  if (request.previousRequestId === null) {
    return [];
  }
  const rounds = await findEarlierRounds(tx, request.id);
  if (rounds.length > 0 && request.state !== INSPECTED_STATE) {
    refuseField('requestId', qualityDecisionErrors.requestNotReady.message);
  }
  return rounds;
}

/**
 * Makes this decision wait for another one on the same lot, before it takes the request's own lock:
 * taking the locks in two steps could deadlock. A received lot takes only its own lock: an adjustment
 * on its stock key locks that row too, so those two still run one after the other.
 */
async function waitForDecisionsOnLot(
  tx: AppDatabase,
  branchId: string,
  requestId: string,
): Promise<void> {
  const [request] = await findRequestsToDecide(tx, { requestIds: [requestId], branchId });
  if (request !== undefined && request.source !== GOODS_RECEIPT_SOURCE) {
    await lockOpenRequestsOfStock(tx, request);
  }
}

/** The request to decide, locked: of this branch, at the version the person saw, and ready for a decision. */
export async function loadRequest(tx: AppDatabase, branchId: string, input: RequestToLoad) {
  await waitForDecisionsOnLot(tx, branchId, input.requestId);
  return loadDecidable(
    await findRequestToDecide(tx, { requestId: input.requestId, branchId }),
    input,
  );
}
