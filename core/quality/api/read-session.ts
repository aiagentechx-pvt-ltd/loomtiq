import type { QualityReader } from '../application/read-worklist';
import type { QualityDeps } from './deps';
import type { SignedIn } from './request';

/** Reads run in the signed-in user's scope, at the active branch. */
export function readerOf(principal: SignedIn, deps: QualityDeps): QualityReader {
  return {
    db: deps.db,
    auth: principal.auth,
    resolver: deps.resolver,
    branchId: principal.branchId,
    ports: deps.ports,
  };
}
