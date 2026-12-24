import { expect, type Page } from '@playwright/test';
import type { PolicyView, UpdatePolicyInput } from '@loomtiq/contracts';
import { callApi } from './app';

const POLICY_PATH = '/v1/access/policy';
/** The API may use a policy it has read for 30 seconds more. */
const POLICY_REACHES_SESSIONS_MS = 40_000;

/** `null` leaves the value to the default. */
interface IdleLimit {
  readonly idleMinutes: number | null;
  readonly warnSeconds: number | null;
}

async function readPolicy(page: Page): Promise<PolicyView> {
  return callApi<PolicyView>(page, { method: 'GET', path: POLICY_PATH });
}

/** The limit the customer set, to hand back to `setIdleLimit` after a test. */
export async function readIdleLimit(page: Page): Promise<IdleLimit> {
  const { values } = await readPolicy(page);
  const ownValue = (name: string) => {
    const field = values[name];
    return field?.source === 'customer' ? Number(field.value) : null;
  };
  return { idleMinutes: ownValue('idleMinutes'), warnSeconds: ownValue('warnSeconds') };
}

export async function setIdleLimit(page: Page, limit: IdleLimit): Promise<void> {
  const { version } = await readPolicy(page);
  const change: UpdatePolicyInput = { application: null, version, values: limit };
  await callApi(page, { method: 'PATCH', path: POLICY_PATH, body: change });
}

export async function waitForIdleLimit(page: Page, minutes: number): Promise<void> {
  await expect
    .poll(() => readIdleLimitSeconds(page), { timeout: POLICY_REACHES_SESSIONS_MS })
    .toBe(minutes * 60);
}

async function readIdleLimitSeconds(page: Page): Promise<number> {
  const session = await callApi<{ idleLimitSeconds: number }>(page, {
    method: 'GET',
    path: '/auth/session',
  });
  return session.idleLimitSeconds;
}
