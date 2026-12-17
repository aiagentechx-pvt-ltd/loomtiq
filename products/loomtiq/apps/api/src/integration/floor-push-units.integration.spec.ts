import { Client } from 'pg';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { applyOrgSeed, useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { FLOOR_PUSH_ACTOR_ID, orgTreeReads, unitIdsAboveBranch } from '../push/floor-push';

const database = useTestDatabase();

/** Child, its level, parent, its level: a branch under a zone, region, region zone and division. */
type TreeLink = readonly [string, string, string, string];

async function adminQuery(text: string, values: unknown[]): Promise<void> {
  const client = new Client({ connectionString: database.adminUrl });
  await client.connect();
  try {
    await client.query(text, values);
  } finally {
    await client.end();
  }
}

describe('units above a branch, read as the floor push reads them (PUSH-T04e)', () => {
  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  it('PUSH-T04e TC3 reads the division, region and zone above the branch on its business date today', async () => {
    const tenant = database.fixture.tenants[0];
    const branch = tenant?.branches[0];
    if (tenant === undefined || branch === undefined) {
      throw new Error('The fixture needs a tenant with a branch.');
    }
    const actor = tenant.users.corporate.id;
    const [division, zoneOfRegion, region, zone] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
    // A visible unit has a code and a name; hidden default units have neither.
    const units: readonly [string, string, string | null, boolean, string | null][] = [
      [branch.companyId, 'company', null, false, null],
      [branch.id, 'branch', null, false, null],
      [division, 'division', 'DIV-N', false, null],
      [zoneOfRegion, 'region_zone', null, true, division],
      [region, 'region', null, true, zoneOfRegion],
      [zone, 'zone', null, true, region],
    ];
    for (const [id, level, code, hidden, defaultFor] of units) {
      await adminQuery(
        `insert into org.unit (id, tenant_id, level, code, name, hidden, active_from, default_for, created_by, updated_by)
         values ($1, $2, $3, $4, $4, $5, '2000-01-01', $6, $7, $7)`,
        [id, tenant.id, level, code, hidden, defaultFor, actor],
      );
    }
    const links: readonly TreeLink[] = [
      [division, 'division', branch.companyId, 'company'],
      [zoneOfRegion, 'region_zone', division, 'division'],
      [region, 'region', zoneOfRegion, 'region_zone'],
      [zone, 'zone', region, 'region'],
      [branch.id, 'branch', zone, 'zone'],
    ];
    for (const [child, childLevel, parent, parentLevel] of links) {
      await adminQuery(
        `insert into org.unit_link (id, tenant_id, child_id, child_level, parent_id, parent_level, valid_from, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, '2000-01-01', $7, $7)`,
        [uuidv7(), tenant.id, child, childLevel, parent, parentLevel, actor],
      );
    }
    const system = {
      tenantId: tenant.id,
      userId: FLOOR_PUSH_ACTOR_ID,
      assignment: { level: 'corporate' as const },
    };

    const above = await withScopedTransaction(
      database.app,
      system,
      orgScopeResolver(database.app),
      (tx) => unitIdsAboveBranch({ branchId: branch.id, at: new Date() }, orgTreeReads(tx)),
    );

    expect(above).toEqual([zone, region, zoneOfRegion, division, branch.companyId]);
  });
});
