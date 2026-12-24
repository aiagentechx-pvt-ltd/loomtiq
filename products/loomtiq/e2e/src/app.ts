import type { Page } from '@playwright/test';
import { z } from 'zod';
import {
  authorisedBranchSchema,
  branchCompanyOptionsSchema,
  type AuthorisedBranch,
  type BranchCompanyOption,
} from '@loomtiq/contracts';

/** The login IAM creates on a development database. The values are in `.env.example`. */
const seededLogin = {
  employeeCode: requiredSetting('IAM_SEED_LOGIN_ID'),
  password: requiredSetting('IAM_SEED_PASSWORD'),
};

export function requiredSetting(name: string): string {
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

interface ApiWrite {
  readonly method: 'POST' | 'PATCH';
  readonly path: string;
  readonly body: unknown;
}

/** Changes something through the API, as the person signed in on the page. */
export async function writeToApi(page: Page, write: ApiWrite): Promise<void> {
  await callApi(page, write);
}

/** Reads from the API, as the person signed in on the page, and checks the answer. */
export async function readFromApi<Answer>(
  page: Page,
  path: string,
  answerSchema: z.ZodType<Answer>,
): Promise<Answer> {
  const text = await callApi(page, { method: 'GET', path });
  return z.object({ ['data']: answerSchema }).parse(JSON.parse(text)).data;
}

async function callApi(
  page: Page,
  call: ApiWrite | { method: 'GET'; path: string; body?: undefined },
): Promise<string> {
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
  return answer.text;
}

/** The active branches the signed-in person may work in. `isDefault` marks the one a new tab opens. */
export function readBranches(page: Page): Promise<AuthorisedBranch[]> {
  return readFromApi(page, '/auth/branches', z.array(authorisedBranchSchema));
}

export async function readFirstCompany(page: Page): Promise<BranchCompanyOption> {
  const { rows } = await readFromApi(
    page,
    '/v1/master-data/organisation/branches/company-options',
    branchCompanyOptionsSchema,
  );
  const [company] = rows;
  if (!company) {
    throw new Error('The tenant has no active company.');
  }
  return company;
}
