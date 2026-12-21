import { Client } from 'pg';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { countingDatabase, useTestDatabase } from '@loomtiq/testing';
import { permissions, type IdentityDirectory, type SignInEventData } from '@loomtiq/access';
import { orgScopeResolver } from '@loomtiq/org';
import { cachedTenantList, TENANT_LIST_REFRESH_MS } from '../system/cached-tenants';
import { productTenants } from '../system/product-tenants';
import { SIGN_IN_EVENT_ACTOR_ID, SignInEventDrain } from '../system/sign-in-events';

const database = useTestDatabase();

describe('which IAM organisations the sign-in event drain takes', () => {
  async function sql(text: string, values: unknown[] = []): Promise<void> {
    const client = new Client({ connectionString: database.adminUrl });
    await client.connect();
    try {
      await client.query(text, values);
    } finally {
      await client.end();
    }
  }

  async function seedUser(tenantId: string, code: string): Promise<void> {
    const id = uuidv7();
    await sql(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, tenantId, code, `Name of ${code}`],
    );
  }

  beforeEach(async () => {
    await database.reset();
  });

  it('lists only the IAM organisations that have a loomtiq user', async () => {
    const ours = uuidv7();
    const another = uuidv7();
    const notYet = uuidv7();
    await seedUser(ours, 'EMP-1');
    // `another` belongs to a different product: IAM holds it, the product database knows nothing of it.
    const tenants = productTenants(database.app, SIGN_IN_EVENT_ACTOR_ID, () =>
      Promise.resolve([another, ours, notYet]),
    );
    expect(await tenants()).toEqual([ours]);
  });

  it('asks IAM for the events of those organisations only, and tells it so on every pass', async () => {
    const ours = uuidv7();
    const another = uuidv7();
    await seedUser(ours, 'EMP-1');
    const asked: (readonly string[])[] = [];
    const acknowledged: (readonly string[])[] = [];
    const identity = {
      takeSignInEvents: (_limit: number, organizationIds: readonly string[]) => {
        asked.push(organizationIds);
        return Promise.resolve<SignInEventData[]>([]);
      },
      acknowledgeSignInEvents: (ids: readonly string[]) => {
        acknowledged.push(ids);
        return Promise.resolve();
      },
    } as unknown as IdentityDirectory;
    const catalogue = new PermissionCatalogue();
    catalogue.register(permissions);
    const drain = new SignInEventDrain(
      { db: database.app, catalogue, resolver: orgScopeResolver(database.app) },
      identity,
      productTenants(database.app, SIGN_IN_EVENT_ACTOR_ID, () => Promise.resolve([another, ours])),
    );
    expect(await drain.runOnce()).toEqual({ written: 0, failed: 0 });
    expect(asked).toEqual([[ours]]);
    // Nothing was delivered, and IAM is still told, so it can remove what nothing will read again.
    expect(acknowledged).toEqual([[]]);
  });

  it('PERF-T13 TC1 thirty drain passes list the organisations and count each tenant user list once', async () => {
    const first = uuidv7();
    const second = uuidv7();
    await seedUser(first, 'EMP-1');
    await seedUser(second, 'EMP-2');
    const organisations = vi.fn(() => Promise.resolve([first, second]));
    const counting = countingDatabase(database.appUrl, 2);
    let now = 0;
    // Built as app.module builds the sign-in drain's tenant source.
    const tenants = cachedTenantList(
      productTenants(counting.db, SIGN_IN_EVENT_ACTOR_ID, organisations),
      TENANT_LIST_REFRESH_MS,
      () => now,
    );
    try {
      expect(await tenants()).toEqual([first, second]);
      const statementsPerRefresh = counting.statements();
      expect(statementsPerRefresh).toBeGreaterThan(0);
      for (let pass = 1; pass < 30; pass += 1) {
        now = pass * 9_000;
        await tenants();
      }
      expect(organisations).toHaveBeenCalledTimes(1);
      expect(counting.statements()).toBe(statementsPerRefresh);
      now = TENANT_LIST_REFRESH_MS;
      await tenants();
      expect(organisations).toHaveBeenCalledTimes(2);
      expect(counting.statements()).toBe(statementsPerRefresh * 2);
    } finally {
      await counting.end();
    }
  });
});
