import { PermissionCatalogue } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { applyOrgSeed, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { orgScopeResolver, setBranchTimeZone } from '@loomtiq/org';
import { orgBusinessToday } from '../business-date';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
/** 19:30 UTC on 21 Nov is 01:00 IST on 22 Nov, and 11:30 on 21 Nov in Los Angeles. */
const instant = new Date('2026-11-21T19:30:00Z');
const today = orgBusinessToday(() => instant);

function tenant() {
  const found = database.fixture.tenants[0];
  if (!found) {
    throw new Error('the fixture needs a tenant');
  }
  return found;
}

function branchIds(): [string, string] {
  const [first, second] = tenant().branches;
  if (!first || !second) {
    throw new Error('the fixture needs two branches');
  }
  return [first.id, second.id];
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

function caller(user = tenant().users.corporate) {
  return { db: database.app, auth: authOf(user), resolver: orgScopeResolver(database.app) };
}

async function setZone(branchId: string, timeZone: string): Promise<void> {
  const head = tenant().users.corporate;
  await setBranchTimeZone(
    {
      ...caller(head),
      catalogue,
      granted: new Set(),
      actor: { type: 'user', id: head.id, label: head.email },
    },
    branchId,
    { version: 1, timeZone },
  );
}

describe('business date for the access module', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it("uses the active branch's zone: 01:00 IST is already the next day", async () => {
    const [kolkata] = branchIds();
    await setZone(kolkata, 'Asia/Kolkata');
    expect(instant.toISOString().slice(0, 10)).toBe('2026-11-21');
    expect(await today(caller(), kolkata)).toBe('2026-11-22');
  });

  it('falls back to UTC for an active branch with no zone', async () => {
    const [plain] = branchIds();
    expect(await today(caller(), plain)).toBe('2026-11-21');
  });

  it('takes the earliest date across the branches when no branch is active', async () => {
    const [kolkata, losAngeles] = branchIds();
    await setZone(kolkata, 'Asia/Kolkata');
    expect(await today(caller(), null)).toBe('2026-11-22');
    await setZone(losAngeles, 'America/Los_Angeles');
    expect(await today(caller(), null)).toBe('2026-11-21');
  });

  it('falls back to UTC when no branch has a zone', async () => {
    expect(await today(caller(), null)).toBe('2026-11-21');
  });
});
