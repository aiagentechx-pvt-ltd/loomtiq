import 'reflect-metadata';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { permissionKey } from '@loomtiq/auth';
import { allocationErrors, BRANCH_HEADER, supplierPortalErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { orgScopeResolver } from '@loomtiq/org';
import { seedDemo } from '../demo/seed';
import { registeredPermissions } from '../permissions';
import { apparelEditionAt } from '../modules/edited-pack-support';
import { DEFAULT_EDITION } from '../modules/edition';
import { hostUsers, startHostApi, startHostApiOn } from './host-support';

const database = useTestDatabase();
const ALLOCATION_POLICY_FILE = join('inventory', 'allocation-policy.json');
const INVALID_REQUEST = { status: 400, code: 'WRITE-001' };
const UNKNOWN_ID = uuidv7();
/** Controllers with no route that can raise a write error. One that gains such a route binds its filter and leaves this list. */
const CONTROLLERS_WITHOUT_WRITES = [
  'AdapterController',
  'AuditHistoryController',
  'HealthController',
  'IntegrationController',
  'MasterDataController',
  'ProductionController',
];

/** The names of the registered controllers that bind no WriteErrorFilter of their own. */
function controllersWithoutFilter(app: INestApplication): string[] {
  const controllers = [...app.get(ModulesContainer).values()].flatMap((module) =>
    [...module.controllers.values()].map((wrapper) => wrapper.metatype),
  );
  return controllers
    .filter((controller) => controller !== null)
    .filter((controller) => {
      const filters: object[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
      return !filters.some((filter) => filter.constructor.name === 'WriteErrorFilter');
    })
    .map((controller) => controller.name)
    .sort();
}

interface Refusal {
  module: string;
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  status: number;
  code: string;
}

/** One refusal per module: its own code where a request can reach one, else the plain write error. */
const refusals: readonly Refusal[] = [
  { module: 'access', method: 'POST', path: '/v1/access/notices', body: {}, ...INVALID_REQUEST },
  { module: 'files', method: 'POST', path: '/v1/files/uploads', body: {}, ...INVALID_REQUEST },
  {
    module: 'settings',
    method: 'POST',
    path: '/v1/settings/unknown/unknown/tenant/clear',
    body: {},
    ...INVALID_REQUEST,
  },
  { module: 'gate', method: 'POST', path: '/v1/gate/visits', body: {}, ...INVALID_REQUEST },
  {
    module: 'integration',
    method: 'POST',
    path: '/v1/integration/connections',
    body: {},
    ...INVALID_REQUEST,
  },
  {
    module: 'org',
    method: 'POST',
    path: '/v1/master-data/organisation/branches',
    body: {},
    ...INVALID_REQUEST,
  },
  {
    module: 'purchasing',
    method: 'GET',
    path: '/v1/purchasing/supplier-portal/home',
    status: 403,
    code: supplierPortalErrors.notASupplierUser.code,
  },
  {
    module: 'quality',
    method: 'POST',
    path: `/v1/quality/requests/${UNKNOWN_ID}/disposition`,
    body: {},
    ...INVALID_REQUEST,
  },
  {
    module: 'reference',
    method: 'POST',
    path: '/v1/master-data/reference/units',
    body: {},
    ...INVALID_REQUEST,
  },
  { module: 'support', method: 'POST', path: '/v1/support/tickets', body: {}, ...INVALID_REQUEST },
  {
    module: 'workforce',
    method: 'POST',
    path: '/v1/workforce/employees',
    body: {},
    ...INVALID_REQUEST,
  },
];

describe('#385 each module answers its own refusal through the full API', () => {
  let issuer: TestIssuer;
  let token: string;
  let branchId: string;
  let baseUrl: string;
  let baseUrlWithoutPolicy: string;
  const apps: INestApplication[] = [];
  let packRoot: string;
  const { makeOwner } = hostUsers(database, () => issuer);

  async function answerOf(url: string, refusal: Omit<Refusal, 'module' | 'status' | 'code'>) {
    const response = await fetch(`${url}${refusal.path}`, {
      method: refusal.method,
      headers: {
        authorization: `Bearer ${token}`,
        [BRANCH_HEADER]: branchId,
        ...(refusal.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(refusal.body === undefined ? {} : { body: JSON.stringify(refusal.body) }),
    });
    const body: { code?: string } = await response.json();
    return { status: response.status, code: body.code };
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
    await database.reset();
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    branchId = seeded.branchId;
    token = await issuer.issueAccessToken({
      id: owner.id,
      tenantId: owner.tenantId,
      loginId: 'DEMO-OWN',
    });
    const resolver = orgScopeResolver(database.app);
    const started = await startHostApi(database, issuer, resolver);
    apps.push(started.app);
    baseUrl = started.baseUrl;
    packRoot = mkdtempSync(join(tmpdir(), 'host-pack-'));
    cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
    rmSync(join(packRoot, ALLOCATION_POLICY_FILE));
    const withoutPolicy = await startHostApiOn({
      database,
      issuer,
      resolver,
      edition: apparelEditionAt(packRoot),
    });
    apps.push(withoutPolicy.app);
    baseUrlWithoutPolicy = withoutPolicy.baseUrl;
  });

  afterAll(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
    rmSync(packRoot, { recursive: true, force: true });
  });

  it.each(refusals)('#385 TC3 $module answers $code with status $status', async (refusal) => {
    expect(await answerOf(baseUrl, refusal)).toEqual({
      status: refusal.status,
      code: refusal.code,
    });
  });

  it('#385 TC2 every controller the API registers binds a write error filter', async () => {
    const [app] = apps;
    if (app === undefined) throw new Error('The API did not start.');
    expect(controllersWithoutFilter(app)).toEqual(CONTROLLERS_WITHOUT_WRITES);
  });

  it('#385 TC3 inventory answers no_allocation_policy with status 422', async () => {
    const answer = await answerOf(baseUrlWithoutPolicy, {
      method: 'POST',
      path: '/v1/inventory/allocations',
      body: {
        commandId: uuidv7(),
        businessDate: new Date().toISOString().slice(0, 10),
        requestLineIds: [uuidv7()],
      },
    });
    expect(answer).toEqual({ status: 422, code: allocationErrors.noAllocationPolicy.code });
  });
});
