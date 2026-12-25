import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { permissionKey } from '@loomtiq/auth';
import { BRANCH_HEADER } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  countingResolver,
  createTestIssuer,
  useTestDatabase,
  type TestIssuer,
} from '@loomtiq/testing';
import { orgScopeResolver } from '@loomtiq/org';
import type { ResolvedScope, ScopeResolver } from '@loomtiq/tenancy';
import { seedDemo } from '../demo/seed';
import { registeredPermissions } from '../permissions';
import { hostUsers, startHostApi } from './host-support';

const database = useTestDatabase();
const OPENING_BALANCE_PATH = '/v1/inventory/movements/opening-balance';
const BRANCHES_PATH = '/v1/master-data/organisation/branches';
const FABRIC_CODE = 'FAB-WOV-01';

interface Reply {
  status: number;
  body: { code?: string };
}

describe('PERF-T04 the host resolves each scope once per request', () => {
  let issuer: TestIssuer;
  let app: INestApplication | undefined;
  let baseUrl: string;
  let counting: ReturnType<typeof countingResolver>;
  /** What the product resolver answers; a test changes it to move a branch. */
  let override: ResolvedScope | null;
  const { makeOwner, makeUser } = hostUsers(database, () => issuer);

  beforeAll(async () => {
    issuer = await createTestIssuer();
  });

  beforeEach(async () => {
    await database.reset();
    override = null;
    const productResolver = orgScopeResolver(database.app);
    const changeable: ScopeResolver = {
      resolve: (auth) =>
        override && auth.assignment.level === 'branch'
          ? Promise.resolve(override)
          : productResolver.resolve(auth),
    };
    counting = countingResolver(changeable);
    const started = await startHostApi(database, issuer, counting.resolver);
    app = started.app;
    baseUrl = started.baseUrl;
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function send(request: {
    method: 'GET' | 'POST';
    path: string;
    bearer: string;
    branchId: string | null;
    body?: unknown;
  }): Promise<Reply> {
    const response = await fetch(`${baseUrl}${request.path}`, {
      method: request.method,
      headers: {
        authorization: `Bearer ${request.bearer}`,
        ...(request.branchId ? { [BRANCH_HEADER]: request.branchId } : {}),
        ...(request.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
    });
    return { status: response.status, body: (await response.json()) as Reply['body'] };
  }

  async function demoShift() {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const storekeeper = await makeUser(
      'STORE-1',
      registeredPermissions.map(permissionKey),
      seeded.branchId,
    );
    return {
      seeded,
      owner,
      branchId: seeded.branchId,
      storekeeperBearer: await storekeeper.token(),
      ownerBearer: await issuer.issueAccessToken({
        id: owner.id,
        tenantId: owner.tenantId,
        loginId: 'DEMO-OWN',
      }),
    };
  }

  type Shift = Awaited<ReturnType<typeof demoShift>>;

  /** One inventory command: the storekeeper opens 40 metres of fabric at the store. A refusal fails the setup. */
  async function openFabric(shift: Shift): Promise<void> {
    const itemId = shift.seeded.itemIds[FABRIC_CODE];
    const toLocationId = shift.seeded.locationIds['STO-A1'];
    if (!itemId || !toLocationId) {
      throw new Error(`PERF-T04 needs the demo item ${FABRIC_CODE} and location STO-A1`);
    }
    const reply = await send({
      method: 'POST',
      path: OPENING_BALANCE_PATH,
      bearer: shift.storekeeperBearer,
      branchId: shift.branchId,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        lines: [
          {
            itemId,
            variantId: null,
            quantity: { value: '40', unit: 'MTR' },
            toLocationId,
            lot: { code: 'WOV-LOT-1' },
          },
        ],
      },
    });
    if (reply.status !== 200) {
      throw new Error(
        `POST ${OPENING_BALANCE_PATH} answered ${reply.status}: ${JSON.stringify(reply.body)}`,
      );
    }
  }

  // Scopes one request resolves: the access module's own corporate-level read (it defaults to
  // corporate) and the user's branch assignment. Before PERF-T04 one command resolved 13 times and two commands 23 (measured 19 Dec 2026).
  const SCOPES_PER_COMMAND = 2;

  it('PERF-T04 TC2 one request resolves each scope once', async () => {
    const shift = await demoShift();
    counting.reset();
    await openFabric(shift);
    expect(counting.calls()).toBe(SCOPES_PER_COMMAND);
  });

  it('PERF-T04 TC3 the next request resolves the scope again', async () => {
    const shift = await demoShift();
    counting.reset();
    await openFabric(shift);
    await openFabric(shift);
    expect(counting.calls()).toBe(2 * SCOPES_PER_COMMAND);
  });

  it('PERF-T04 TC4 a branch moved between two requests is seen by the second', async () => {
    const shift = await demoShift();
    await openFabric(shift);
    override = { branchIds: [uuidv7()], companyIds: [] };
    const second = await send({
      method: 'GET',
      path: '/v1/inventory/stock',
      bearer: shift.storekeeperBearer,
      branchId: shift.branchId,
    });
    expect(second.status).toBe(403);
    expect(second.body.code).toBe('AUTH-006');
  });

  it('PERF-T04 TC5 org reads bypass the request memo', async () => {
    const shift = await demoShift();
    // A request that only passes the access guard: the guard's own resolves.
    counting.reset();
    await send({ method: 'GET', path: '/auth/menu', bearer: shift.ownerBearer, branchId: null });
    const guardOnly = counting.calls();
    const created = await send({
      method: 'POST',
      path: BRANCHES_PATH,
      bearer: shift.ownerBearer,
      branchId: null,
      body: {
        code: 'NEW-1',
        name: 'Branch NEW-1',
        companyId: shift.seeded.companyId,
        address: 'Export Processing Zone',
        latitude: 7.17,
        longitude: 79.88,
        timeZone: 'Asia/Kolkata',
        registeredName: 'Company A (Pvt) Ltd',
        registrationNo: 'PV-100',
        taxNo: 'VAT-100',
        registeredAddress: '1 Harbour Road',
      },
    });
    if (created.status !== 200) {
      throw new Error(
        `POST ${BRANCHES_PATH} answered ${created.status}: ${JSON.stringify(created.body)}`,
      );
    }
    counting.reset();
    const listed = await send({
      method: 'GET',
      path: `${BRANCHES_PATH}?companyId=${shift.seeded.companyId}`,
      bearer: shift.ownerBearer,
      branchId: null,
    });
    expect(JSON.stringify(listed.body)).toContain('NEW-1');
    // If org had the memoised resolver, its reads would join the guard's and the count would equal guardOnly.
    expect(counting.calls()).toBeGreaterThan(guardOnly);
  });
});
