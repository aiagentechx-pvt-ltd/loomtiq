import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import { PermissionCatalogue, createAccessTokenVerifier, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import {
  ItemChangeListeners,
  createItem,
  permissions as masterDataPermissions,
} from '@loomtiq/master-data';
import { applyEntitlement } from '@loomtiq/entitlements';
import { orgScopeResolver } from '@loomtiq/org';
import {
  createUnitOfMeasure,
  permissions as referencePermissions,
  type ReferenceWriteDeps,
} from '@loomtiq/reference';
import {
  applyOrgSeed,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import type { IdentityDirectory } from '@loomtiq/access';
import { BRANCH_HEADER, holdReasonListSchema } from '@loomtiq/contracts';
import type { ScopeResolver } from '@loomtiq/tenancy';
import { applyItemChange } from '@loomtiq/inventory';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';
import { PRODUCT_KEY } from '../plan-resources';
import { buildModulePorts } from '../modules/ports';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

interface Reply {
  status: number;
  body: Record<string, unknown>;
}

/** HOST-1 tests never call IAM; every method refuses. */
function unusedIdentity(): IdentityDirectory {
  const refuse = () => Promise.reject(new Error('not used'));
  return new Proxy({} as IdentityDirectory, {
    get: (_target, property) => {
      if (property === 'takeSignInEvents') {
        return () => Promise.resolve([]);
      }
      if (property === 'acknowledgeSignInEvents' || property === 'updateLogin') {
        return () => Promise.resolve();
      }
      if (property === 'findLoginUserId' || property === 'readPasswordChangedAt') {
        return () => Promise.resolve(null);
      }
      if (property === 'countOtherSessions') {
        return () => Promise.resolve(0);
      }
      if (property === 'endSignIns') {
        return () => Promise.resolve();
      }
      if (property === 'endOtherSessions') {
        return () => Promise.resolve({ endedRefreshTokenIds: [] });
      }
      if (
        property === 'discardLogin' ||
        property === 'revokeSessions' ||
        property === 'disableLogin' ||
        property === 'enableLogin'
      ) {
        return () => Promise.resolve();
      }
      return refuse;
    },
  });
}

describe('HOST-1 registered inventory, purchasing and quality modules', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  let resolver: ScopeResolver;

  function home(): SeededTenant {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('the fixture needs a tenant');
    }
    return tenant;
  }

  async function sql<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<T[]> {
    const client = new Client({ connectionString: database.adminUrl });
    await client.connect();
    try {
      return (await client.query(text, values)).rows as T[];
    } finally {
      await client.end();
    }
  }

  async function makeUser(
    code: string,
    keys: readonly string[],
  ): Promise<{ id: string; token: () => Promise<string>; branchId: string }> {
    const tenant = home();
    const branch = tenant.branches[0];
    if (!branch) {
      throw new Error('the fixture needs a branch');
    }
    const id = uuidv7();
    const roleId = uuidv7();
    await sql(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, tenant.id, code, `Name of ${code}`],
    );
    await sql(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, $3, $3, $4, $4)`,
      [roleId, tenant.id, `role-${code}`, id],
    );
    for (const key of keys) {
      await sql(
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), tenant.id, roleId, key, id],
      );
    }
    await sql(
      `insert into access.scope_assignment
         (id, tenant_id, user_id, role_id, level, branch_id, created_by, updated_by)
       values ($1, $2, $3, $4, 'branch', $5, $3, $3)`,
      [uuidv7(), tenant.id, id, roleId, branch.id],
    );
    return {
      id,
      branchId: branch.id,
      token: () => issuer.issueAccessToken({ id, tenantId: tenant.id, loginId: code }),
    };
  }

  async function planWith(features: string[]): Promise<void> {
    await applyEntitlement(database.app, {
      tenantId: home().id,
      operator: { id: uuidv7(), label: 'platform ops' },
      plan: {
        product: PRODUCT_KEY,
        planCode: 'test',
        features,
        limits: {},
        validFrom: '2020-01-01',
        validTo: null,
        state: 'active',
      },
      today: '2026-12-25',
    });
  }

  async function fetchJson(request: {
    verb: string;
    route: string;
    token: string;
    branchId?: string;
    jsonBody?: unknown;
  }): Promise<Reply> {
    const response = await fetch(`${baseUrl}${request.route}`, {
      method: request.verb,
      headers: {
        authorization: `Bearer ${request.token}`,
        ...(request.branchId === undefined ? {} : { [BRANCH_HEADER]: request.branchId }),
        ...(request.jsonBody === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(request.jsonBody === undefined ? {} : { body: JSON.stringify(request.jsonBody) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    };
  }

  beforeAll(async () => {
    resolver = orgScopeResolver(database.app);
    issuer = await createTestIssuer();
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const env: AppEnv = {
      NODE_ENV: 'development',
      PORT: 0,
      DATABASE_URL: database.appUrl,
      IAM_BASE_URL: new URL(issuer.issuer).origin,
      iamIssuer: issuer.issuer,
      IAM_API_AUDIENCE: issuer.audience,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_REDIRECT_URI: `${webOrigin}/auth/callback`,
      AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
      AUTH_WEB_ORIGIN: webOrigin,
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
    };
    app = await NestFactory.create(
      AppModule.register(env, { access: { verifier, resolver, identity: unusedIdentity() } }),
      { logger: false },
    );
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The api did not bind a TCP port.');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
  });

  afterAll(async () => {
    await app.close();
  });

  it('HOST-1 TC1 boots and serves inventory stock-state labels and locations', async () => {
    const user = await makeUser('INV-HOST', ['inventory.stock.view']);
    const labels = await fetchJson({
      verb: 'GET',
      route: '/v1/inventory/stock-state-labels',
      token: await user.token(),
      branchId: user.branchId,
    });
    expect(labels.status).toBe(200);
    const states = (labels.body['data'] as { states: { key: string; label: string }[] }).states;
    expect(states.some((state) => state.label === 'QC pending')).toBe(true);

    const locations = await fetchJson({
      verb: 'GET',
      route: '/v1/inventory/locations',
      token: await user.token(),
      branchId: user.branchId,
    });
    expect(locations.status).toBe(200);
  });

  it('#1763 TC1 serves the hold reasons of the edition, in English', async () => {
    const user = await makeUser('INV-HOLD', ['inventory.stock.view']);

    const reply = await fetchJson({
      verb: 'GET',
      route: '/v1/inventory/hold-reasons',
      token: await user.token(),
      branchId: user.branchId,
    });

    expect(reply.status).toBe(200);
    expect(holdReasonListSchema.parse(reply.body['data']).reasons).toContainEqual({
      code: 'damage_suspected',
      messageKey: 'pack.apparel.holdReason.damage_suspected',
      label: 'Damage suspected',
    });
  });

  it('HOST-1 TC5 item create copies into inventory and rolls both back on listener failure', async () => {
    const head = home().users.corporate;
    const ports = buildModulePorts({ db: database.app, resolver });
    const catalogue = new PermissionCatalogue();
    catalogue.register([...referencePermissions, ...masterDataPermissions]);
    const referenceWrite: ReferenceWriteDeps = {
      db: database.app,
      auth: { tenantId: head.tenantId, userId: head.id, assignment: head.assignment },
      resolver,
      catalogue,
      granted: new Set(referencePermissions.map(permissionKey)),
      actor: { type: 'user', id: head.id, label: head.email },
    };
    const unit = await createUnitOfMeasure(referenceWrite, {
      code: 'PCS',
      name: 'Piece',
      standardCode: 'H87',
    });

    const created = await createItem(
      {
        db: database.app,
        auth: { tenantId: head.tenantId, userId: head.id, assignment: head.assignment },
        resolver,
        catalogue,
        granted: new Set(masterDataPermissions.map(permissionKey)),
        actor: { type: 'user', id: head.id, label: head.email },
        isActiveUnit: ports.isActiveUnit,
        listeners: ports.itemListeners,
      },
      {
        code: 'BTN-01',
        name: 'Button',
        baseUnitId: unit.data.id,
        baseDecimals: 0,
      },
    );
    const copies = await sql<{ id: string }>('select id from inventory.item_copy where id = $1', [
      created.data.id,
    ]);
    expect(copies).toHaveLength(1);

    const failing = new ItemChangeListeners();
    failing.register(applyItemChange);
    failing.register(async () => {
      throw new Error('listener failed after the copy');
    });
    await expect(
      createItem(
        {
          db: database.app,
          auth: { tenantId: head.tenantId, userId: head.id, assignment: head.assignment },
          resolver,
          catalogue,
          granted: new Set(masterDataPermissions.map(permissionKey)),
          actor: { type: 'user', id: head.id, label: head.email },
          isActiveUnit: ports.isActiveUnit,
          listeners: failing,
        },
        {
          code: 'ZIP-01',
          name: 'Zip',
          baseUnitId: unit.data.id,
          baseDecimals: 0,
        },
      ),
    ).rejects.toThrow('listener failed after the copy');
    const items = await sql<{ code: string }>(
      `select code from master_data.item where code = 'ZIP-01'`,
    );
    const rolled = await sql<{ id: string }>(
      `select id from inventory.item_copy where id not in ($1)`,
      [created.data.id],
    );
    expect(items).toHaveLength(0);
    expect(rolled).toHaveLength(0);
  });

  it('#1516 TC3 serves the recipes when the plan includes production', async () => {
    await planWith(['core', 'food-ops', 'production']);
    const user = await makeUser('PRD-HOST', ['production.recipe.view']);
    const recipes = await fetchJson({
      verb: 'GET',
      route: '/v1/production/recipes',
      token: await user.token(),
      branchId: user.branchId,
    });
    expect(recipes.status).toBe(200);
    expect(recipes.body['data']).toMatchObject({ rows: [] });
  });

  it('#1516 TC4 refuses a production route and leaves production out of the menu when the plan lacks it', async () => {
    await planWith(['core', 'food-ops']);
    const user = await makeUser('PRD-HOST', ['production.recipe.view', 'inventory.stock.view']);
    const request = { verb: 'GET', token: await user.token(), branchId: user.branchId };
    const refused = await fetchJson({ ...request, route: '/v1/production/recipes' });
    expect(refused).toMatchObject({ status: 403, body: { code: 'ENT-003', module: 'production' } });

    const menu = await fetchJson({ ...request, route: '/auth/menu' });
    const modules = (menu.body['menus'] as { module: string }[]).map(({ module }) => module);
    expect(modules).toEqual(['inventory']);
  });
});
