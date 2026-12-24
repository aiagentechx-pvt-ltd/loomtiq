import { expect, test, type Page } from '@playwright/test';
import {
  enterPassword,
  openSignInPage,
  readBranches,
  readFirstCompany,
  signIn,
  submitSignIn,
} from './app';
import {
  lowestIdleLimit,
  readCustomerIdleLimit,
  setIdleLimit,
  waitForIdleLimit,
  type IdleLimit,
} from './idle-limit';

const COMPANIES_SCREEN = '/master-data/organisation/companies';

const branchButton = (page: Page) => page.getByRole('button', { name: /^Branch: / });

test('#168 TC1 signing in with an employee code opens the home page', async ({ page }) => {
  await signIn(page);

  await expect(page.getByRole('heading', { level: 1, name: 'My Home' })).toBeVisible();
  // The page draws the greeting itself. The heading stays when the page below it fails.
  await expect(page.getByText(/^Good (morning|afternoon|evening), /)).toBeVisible();
});

test('#168 TC2 choosing another branch in the top bar moves the tab to it', async ({ page }) => {
  await signIn(page);
  await expect(branchButton(page)).toBeVisible();
  const branches = await readBranches(page);
  // The branch that opened is the default now: it is the last one used.
  const openBranch = branches.find((branch) => branch.isDefault);
  const otherBranch = branches.find((branch) => branch.name !== openBranch?.name);
  if (!otherBranch) {
    throw new Error('The suite needs two branches with different names.');
  }

  await branchButton(page).click();
  await page
    .getByRole('menuitemradio')
    .filter({ has: page.getByText(otherBranch.code, { exact: true }) })
    .click();

  await expect(branchButton(page).getByText(otherBranch.name, { exact: true })).toBeVisible();
});

test('#168 TC3 the company master lists the companies of the tenant', async ({ page }) => {
  await signIn(page);
  const company = await readFirstCompany(page);

  await page.goto(COMPANIES_SCREEN);

  await expect(page.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: company.code, exact: true })).toBeVisible();
});

test.describe('the idle limit at its lowest value', () => {
  // The limit is real time on the server's clock, so a faked browser clock would not reach it.
  const IDLE_LIMIT_MS = lowestIdleLimit.idleMinutes * 60_000;
  const LOCK_SHOWS_WITHIN_MS = IDLE_LIMIT_MS + 30_000;
  const REST_OF_TEST_MS = 60_000;
  let customerLimit: IdleLimit | undefined;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(REST_OF_TEST_MS);
    const page = await browser.newPage();
    await signIn(page);
    customerLimit = await readCustomerIdleLimit(page);
    await setIdleLimit(page, lowestIdleLimit);
    await waitForIdleLimit(page, lowestIdleLimit.idleMinutes);
    await page.close();
  });

  test.afterAll(async ({ browser }) => {
    if (!customerLimit) {
      return;
    }
    // A new sign-in, because a locked session may not change the policy.
    const page = await browser.newPage();
    await signIn(page);
    await setIdleLimit(page, customerLimit);
    await page.close();
  });

  test('#168 TC4 a kept session locks at the limit, and the password opens the same screen', async ({
    page,
  }) => {
    test.setTimeout(LOCK_SHOWS_WITHIN_MS + REST_OF_TEST_MS);
    await openSignInPage(page);
    await page.getByLabel('Keep me signed in').check();
    const signedInFrom = Date.now();
    await submitSignIn(page);
    await page.goto(COMPANIES_SCREEN);
    const screen = page.getByRole('heading', { level: 1, name: 'Companies' });
    await expect(screen).toBeVisible();

    const lock = page.getByRole('heading', { name: 'Session timed out' });
    await expect(lock).toBeVisible({ timeout: LOCK_SHOWS_WITHIN_MS });
    expect(Date.now() - signedInFrom).toBeGreaterThanOrEqual(IDLE_LIMIT_MS);

    await enterPassword(page);
    await page.getByRole('button', { name: 'Sign in again' }).click();
    await expect(lock).toBeHidden();
    await expect(screen).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(COMPANIES_SCREEN);
  });
});
