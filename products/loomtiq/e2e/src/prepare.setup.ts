import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test as setup, type Page } from '@playwright/test';
import type { CreateBranchInput } from '@loomtiq/contracts';
import { callApi, readBranches, readCompanies, signIn } from './app';

const API_FOLDER = resolve(__dirname, '../../apps/api');

const secondBranch = {
  code: 'SMOKE-2',
  name: 'Second smoke branch',
  address: '2 Test Road',
  latitude: null,
  longitude: null,
  timeZone: 'Europe/London',
  registeredName: 'Smoke Test Limited',
  registrationNo: 'SMOKE-REG',
  taxNo: 'SMOKE-TAX',
  registeredAddress: '2 Test Road',
  exportCode: null,
  customsCode: null,
};

setup('the tenant has two branches, and sign-in opens one of them', async ({ page }) => {
  // The first person to sign in becomes the owner, whom the demo seed acts for.
  await signIn(page);
  if ((await readBranches(page)).length === 0) {
    seedDemo();
  }
  const [firstBranch, ...others] = await readBranches(page);
  if (others.length === 0) {
    await createSecondBranch(page);
  }
  // With no default, sign-in stops at a page that asks for the branch.
  if (firstBranch && !(await readBranches(page)).some((branch) => branch.isDefault)) {
    await callApi(page, {
      method: 'PATCH',
      path: '/auth/default-branch',
      body: { branchId: firstBranch.id },
    });
  }
});

/** Runs the built seed: `pnpm demo:seed` would rebuild the folder the API is running from. */
function seedDemo(): void {
  execFileSync(process.execPath, ['dist/demo-seed.js', '--yes'], {
    cwd: API_FOLDER,
    stdio: 'inherit',
  });
}

async function createSecondBranch(page: Page): Promise<void> {
  const [company] = await readCompanies(page);
  if (!company) {
    throw new Error('The tenant has a branch and no company, so a second branch has no owner.');
  }
  const branch: CreateBranchInput = { ...secondBranch, companyId: company.id };
  await callApi(page, {
    method: 'POST',
    path: '/v1/master-data/organisation/branches',
    body: branch,
  });
}
