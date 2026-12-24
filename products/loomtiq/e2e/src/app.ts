import type { Page } from '@playwright/test';
import type { BranchCompanyOption, BranchCompanyOptions } from '@loomtiq/contracts';

/** The login IAM creates on a development database. The values are in `.env.example`. */
const seededLogin = {
  employeeCode: requiredSetting('IAM_SEED_LOGIN_ID'),
  password: requiredSetting('IAM_SEED_PASSWORD'),
};

function requiredSetting(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Copy .env.example to .env, then run pnpm e2e.`);
  }
  return value;
}

/** Signs in as the seeded user and waits for the web app to take over from the sign-in page. */
export async function signIn(page: Page): Promise<void> {
  await openSignInPage(page);
  await submitSignIn(page);
}

export async function openSignInPage(page: Page): Promise<void> {
  await page.goto('/auth/login');
}

export async function submitSignIn(page: Page): Promise<void> {
  await page.getByLabel('Employee code').fill(seededLogin.employeeCode);
  await enterPassword(page);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('/');
}

export async function enterPassword(page: Page): Promise<void> {
  await page.getByLabel('Password', { exact: true }).fill(seededLogin.password);
}

interface Branch {
  readonly id: string;
  readonly name: string;
  /** The branch a new tab opens: the last one used, or the person's own default. */
  readonly isDefault: boolean;
}

/** The branches the signed-in person may work in. */
export async function readBranches(page: Page): Promise<Branch[]> {
  return callApi<Branch[]>(page, { method: 'GET', path: '/auth/branches' });
}

/** The companies of the tenant, as the branch form offers them. */
export async function readCompanies(page: Page): Promise<readonly BranchCompanyOption[]> {
  const companies = await callApi<BranchCompanyOptions>(page, {
    method: 'GET',
    path: '/v1/master-data/organisation/branches/company-options',
  });
  return companies.rows;
}

interface ApiCall {
  readonly method: 'GET' | 'POST' | 'PATCH';
  readonly path: string;
  readonly body?: unknown;
}

/** Calls the API from the page, as the person signed in there, and returns the answer's `data`. */
export async function callApi<Answer>(page: Page, call: ApiCall): Promise<Answer> {
  const answer = await page.evaluate(async ({ method, path, body }) => {
    const response = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, ok: response.ok, text: await response.text() };
  }, call);
  if (!answer.ok) {
    throw new Error(`${call.method} ${call.path} answered ${answer.status}: ${answer.text}`);
  }
  // A 204 has no body; its callers read no answer.
  const envelope = answer.text === '' ? {} : JSON.parse(answer.text);
  return envelope.data;
}
