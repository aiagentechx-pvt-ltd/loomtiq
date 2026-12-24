import { expect, type Page } from '@playwright/test';
import {
  policyRanges,
  policyViewSchema,
  sessionViewSchema,
  type PolicyView,
  type UpdatePolicyInput,
} from '@loomtiq/contracts';
import { readFromApi, writeToApi } from './app';

const POLICY_PATH = '/v1/access/policy';
/** The API keeps a policy for 30 seconds (`POLICY_CACHE_MS` in `core/access`); this adds a margin. */
const POLICY_REACHES_SESSIONS_MS = 40_000;

/** `null` leaves the value to the default. */
export interface IdleLimit {
  readonly idleMinutes: number | null;
  readonly warnSeconds: number | null;
}

export const lowestIdleLimit = {
  idleMinutes: policyRanges.idleMinutes.min,
  warnSeconds: policyRanges.warnSeconds.min,
};

const defaultIdleLimit: IdleLimit = { idleMinutes: null, warnSeconds: null };

function readPolicy(page: Page): Promise<PolicyView> {
  return readFromApi(page, POLICY_PATH, policyViewSchema);
}

/** The limit the customer set, to put back after the test. */
export async function readCustomerIdleLimit(page: Page): Promise<IdleLimit> {
  const { values } = await readPolicy(page);
  const customerValue = (name: keyof IdleLimit) => {
    const field = values[name];
    return field?.source === 'customer' ? Number(field.value) : null;
  };
  const limit = {
    idleMinutes: customerValue('idleMinutes'),
    warnSeconds: customerValue('warnSeconds'),
  };
  // A run that was killed leaves the lowest limit behind. It must not come back as the customer's own.
  const leftBehind =
    limit.idleMinutes === lowestIdleLimit.idleMinutes &&
    limit.warnSeconds === lowestIdleLimit.warnSeconds;
  return leftBehind ? defaultIdleLimit : limit;
}

export async function setIdleLimit(page: Page, limit: IdleLimit): Promise<void> {
  const { version } = await readPolicy(page);
  const change: UpdatePolicyInput = { application: null, version, values: limit };
  await writeToApi(page, { method: 'PATCH', path: POLICY_PATH, body: change });
}

export async function waitForIdleLimit(page: Page, minutes: number): Promise<void> {
  await expect
    .poll(() => readIdleLimitSeconds(page), { timeout: POLICY_REACHES_SESSIONS_MS })
    .toBe(minutes * 60);
}

async function readIdleLimitSeconds(page: Page): Promise<number> {
  const session = await readFromApi(page, '/auth/session', sessionViewSchema);
  return session.idleLimitSeconds;
}
