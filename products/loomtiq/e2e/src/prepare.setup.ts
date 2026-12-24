import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test as setup, type Page } from '@playwright/test';
import {
  branchSchema,
  type CreateBranchInput,
  type SetBranchActiveInput,
} from '@loomtiq/contracts';
import { readBranches, readFirstCompany, readFromApi, signIn, writeToApi } from './app';

const API_FOLDER = resolve(__dirname, '../../apps/api');
const BRANCHES_PATH = '/v1/master-data/organisation/branches';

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
  await ensureFirstBranch(page);
  await ensureSecondBranch(page);
  await ensureDefaultBranch(page);
});

async function ensureFirstBranch(page: Page): Promise<void> {
  if ((await readBranches(page)).length > 0) {
    return;
  }
  // The built seed: `pnpm demo:seed` would rebuild the folder the API is running from.
  execFileSync(process.execPath, ['dist/demo-seed.js', '--yes'], {
    cwd: API_FOLDER,
    stdio: 'inherit',
  });
  if ((await readBranches(page)).length === 0) {
    throw new Error('The demo seed left the tenant without a branch.');
  }
}

async function ensureSecondBranch(page: Page): Promise<void> {
  if ((await readBranches(page)).length > 1) {
    return;
  }
  const existing = await readFromApi(
    page,
    `${BRANCHES_PATH}/${secondBranch.code}`,
    branchSchema.nullable(),
  );
  if (existing?.active) {
    throw new Error(`${existing.code} is the only active branch. Make another branch active.`);
  }
  if (existing) {
    const activation: SetBranchActiveInput = { active: true, version: existing.version };
    await writeToApi(page, {
      method: 'POST',
      path: `${BRANCHES_PATH}/${existing.code}/status`,
      body: activation,
    });
    return;
  }
  const company = await readFirstCompany(page);
  const branch: CreateBranchInput = { ...secondBranch, companyId: company.id };
  await writeToApi(page, { method: 'POST', path: BRANCHES_PATH, body: branch });
}

/** With no default, sign-in stops at a page that asks for the branch. */
async function ensureDefaultBranch(page: Page): Promise<void> {
  const branches = await readBranches(page);
  if (branches.some((branch) => branch.isDefault)) {
    return;
  }
  await writeToApi(page, {
    method: 'PATCH',
    path: '/auth/default-branch',
    body: { branchId: branches[0]?.id },
  });
}
