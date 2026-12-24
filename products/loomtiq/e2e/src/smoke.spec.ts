import { expect, test, type Page } from '@playwright/test';
import {
  enterPassword,
  openSignInPage,
  readBranches,
  readCompanies,
  signIn,
  submitSignIn,
} from './app';
import { readIdleLimit, setIdleLimit, waitForIdleLimit } from './idle-limit';

const companiesScreen = '/master-data/organisation/companies';

const branchButton = (page: Page) => page.getByRole('button', { name: /^Branch: / });

test('#168 TC1 signing in with an employee code opens the home page', async ({ page }) => {
  await signIn(page);

  await expect(branchButton(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('#168 TC2 choosing another branch in the top bar moves the tab to it', async ({ page }) => {
  await signIn(page);
  await expect(branchButton(page)).toBeVisible();
  // The branch that opened is the default now: it is the last one used.
  const otherBranch = (await readBranches(page)).find((branch) => !branch.isDefault);
  if (!otherBranch) {
    throw new Error('The suite needs two branches; prepare.setup.ts makes the second.');
  }

  await branchButton(page).click();
  await page.getByRole('menuitemradio', { name: otherBranch.name }).click();

  await expect(branchButton(page)).toContainText(otherBranch.name);
});

test('#168 TC3 the company master lists the companies of the tenant', async ({ page }) => {
  await signIn(page);
  await page.goto(companiesScreen);

  await expect(page.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();
  for (const company of await readCompanies(page)) {
    await expect(page.getByRole('row').filter({ hasText: company.code })).toBeVisible();
  }
});

test.describe('the idle limit at its lowest value', () => {
  // The limit is real time on the server's clock, so a faked browser clock would not reach it.
  const lowest = { idleMinutes: 1, warnSeconds: 15 };
  let before: Awaited<ReturnType<typeof readIdleLimit>>;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(60_000);
    const page = await browser.newPage();
    await signIn(page);
    before = await readIdleLimit(page);
    await setIdleLimit(page, lowest);
    await waitForIdleLimit(page, lowest.idleMinutes);
    await page.close();
  });

  // A new sign-in, because a locked session may not change the policy.
  test.afterAll(async ({ browser }) => {
    const page = await browser.newPage();
    await signIn(page);
    await setIdleLimit(page, before);
    await page.close();
  });

  test('#168 TC4 a kept session locks at the limit, and the password opens the same screen', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await openSignInPage(page);
    await page.getByLabel('Keep me signed in').check();
    await submitSignIn(page);
    await page.goto(companiesScreen);
    const screen = page.getByRole('heading', { level: 1, name: 'Companies' });
    await expect(screen).toBeVisible();

    const lock = page.getByRole('heading', { name: 'Session timed out' });
    await expect(lock).toBeVisible({ timeout: 90_000 });

    await enterPassword(page);
    await page.getByRole('button', { name: 'Sign in again' }).click();
    await expect(lock).toBeHidden();
    await expect(screen).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(companiesScreen);
  });
});
