import { permissionKey } from '@loomtiq/auth';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import {
  accessRequestApprove,
  fulfilAccessRequest,
  readAccessRequestView,
  type WorkforceWriteDeps,
} from '@loomtiq/workforce';
import type { AccessRequestMarker } from '@loomtiq/access';
import { systemContext, systemPurpose, type SystemEnv } from './system-caller';

/** The audit actor id of the access-request mark. Never change it: audit rows name it. */
export const ACCESS_REQUEST_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2119';

/** A version conflict means someone else changed the request a moment ago. A re-read settles it. */
const ATTEMPTS = 3;

/**
 * Closes a Workforce access request once the access module has made the user. Workforce and access cannot
 * share a transaction (rule 2), so this runs after the user commits, as a system caller that holds
 * only `workforce.access-request.approve`.
 *
 * It is idempotent. A request already fulfilled is success, and a stale version is read again
 * rather than failed, so the access module can call it as often as it needs to.
 */
export function accessRequestMarker(env: SystemEnv): AccessRequestMarker {
  const purpose = systemPurpose(env.catalogue, {
    id: ACCESS_REQUEST_ACTOR_ID,
    name: 'access request',
    keys: [permissionKey(accessRequestApprove)],
  });
  return async (tenantId, requestId) => {
    const workforce: WorkforceWriteDeps = systemContext(env, purpose, tenantId);
    for (let attempt = 1; ; attempt += 1) {
      const request = await readAccessRequestView(workforce, requestId);
      if (!request) {
        throw new Error(`Access request ${requestId} cannot be read.`);
      }
      if (request.state === 'fulfilled') {
        return;
      }
      try {
        await fulfilAccessRequest(workforce, requestId, { version: request.version });
        return;
      } catch (error) {
        // Only a version conflict is read again. The access module owns the other retries, so
        // the tries are not nested.
        const conflict = error instanceof WriteError && error.code === WriteErrorCode.conflict;
        if (!conflict || attempt >= ATTEMPTS) {
          throw error;
        }
      }
    }
  };
}
