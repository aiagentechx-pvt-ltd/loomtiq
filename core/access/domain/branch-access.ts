import type { BranchAccessState } from '@loomtiq/contracts';

/** The newest branch access request of a user, as far as the state rule needs it. */
export interface NewestRequest {
  status: 'waiting' | 'declined' | 'approved';
  sentAt: Date;
  /** For an approved request: the branch it assigned is in the user's list now. */
  branchListed: boolean;
}

export interface BranchAccessFacts {
  /** The branch a request last worked in. It is kept when the branch is taken away. */
  lastBranchId: string | null;
  /** When the user last came to work in a branch: a request moved into it. */
  lastBranchAt: Date | null;
  newest: NewestRequest | null;
}

export interface BranchAccessDecision {
  state: BranchAccessState;
  /** Whether the newest request belongs in the answer. */
  showsRequest: boolean;
  /** The branch to name as lost. Set only in `withdrawn`. */
  lostBranchId: string | null;
}

/**
 * Which no-branch screen a user sees. A request counts while it is newer than
 * the user's last move into a branch: a request is only accepted from a user with no branch, so a
 * later move into a branch means the request is settled and anything after it is a new story.
 * A waiting request always counts. An approved request also counts while the branch it assigned is still the user's, so the screen
 * can say it was assigned after the user's first request in it. Without a counting request, a user
 * who has worked in a branch has had it withdrawn, and anyone else has never been assigned one.
 */
export function decideBranchAccess(facts: BranchAccessFacts): BranchAccessDecision {
  const { newest, lastBranchAt, lastBranchId } = facts;
  const settled =
    lastBranchAt !== null && newest !== null && newest.sentAt.getTime() <= lastBranchAt.getTime();
  const stillAssigned = newest?.status === 'approved' && newest.branchListed;
  // A waiting request always counts: only one may wait, so hiding it would leave no way to ask.
  if (newest && (newest.status === 'waiting' || !settled || stillAssigned)) {
    return { state: newest.status, showsRequest: true, lostBranchId: null };
  }
  if (lastBranchId) {
    return { state: 'withdrawn', showsRequest: false, lostBranchId: lastBranchId };
  }
  return { state: 'never-assigned', showsRequest: false, lostBranchId: null };
}
