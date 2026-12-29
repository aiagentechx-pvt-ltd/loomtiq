import type { CommandSession } from '@loomtiq/write';
import { findRequestToFollow } from '../infra/request-repository';
import { findStockKeysOfRequest } from '../infra/request-stock-key-repository';
import { storeNewRequest, type NewRequestFactoryInput } from './create-request';

const DECIDED_STATE = 'decided';

/**
 * Creates the request for a further inspection of the same stock: it keeps what the first request
 * said, its source document included, and names it. The caller decided the first request in this
 * transaction, so it is not open any more; a finished inspection is never opened again.
 */
export async function createFollowUpRequest(
  session: Pick<CommandSession<unknown>, 'tx' | 'stamp' | 'afterCommit'>,
  factory: NewRequestFactoryInput,
  previousRequestId: string,
): ReturnType<typeof storeNewRequest> {
  const { branchId } = factory;
  const previous = await findRequestToFollow(session.tx, {
    requestId: previousRequestId,
    branchId,
  });
  if (!previous) {
    throw new Error(`Branch ${branchId} has no inspection request ${previousRequestId} to follow.`);
  }
  if (previous.state !== DECIDED_STATE) {
    throw new Error(
      `Inspection request ${previous.number} is ${previous.state}; only a decided one is followed.`,
    );
  }
  return storeNewRequest(session, factory, {
    content: { ...previous.kept, previousRequestId, note: null },
    stockKeys: await findStockKeysOfRequest(session.tx, previousRequestId),
  });
}
