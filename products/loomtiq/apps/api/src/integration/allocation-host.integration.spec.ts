import 'reflect-metadata';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import { createAccessTokenVerifier, permissionKey } from '@loomtiq/auth';
import { BRANCH_HEADER } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import type { IdentityDirectory } from '@loomtiq/access';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import { loadEnv } from '../env';
import { seedDemo } from '../demo/seed';
import { registeredPermissions } from '../permissions';
import { DEFAULT_APPAREL_PACK_ROOT } from '../modules/pack-source';

const database = useTestDatabase();
const ALLOCATION_POLICY_FILE = join('inventory', 'allocation-policy.json');
const PACKAGE_WEIGHT_FILE = join('purchasing', 'package-weight.json');
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

const notUsed = () => Promise.reject(new Error('not used'));
const identity: IdentityDirectory = {
  createLogin: notUsed,
  issueTemporaryPassword: notUsed,
  updateLogin: () => Promise.resolve(),
  discardLogin: () => Promise.resolve(),
  revokeSessions: () => Promise.resolve(),
  disableLogin: () => Promise.resolve(),
  enableLogin: () => Promise.resolve(),
  findLoginUserId: () => Promise.resolve(null),
  readPolicy: notUsed,
  savePolicy: notUsed,
  listNotices: notUsed,
  readNotice: notUsed,
  createNotice: notUsed,
  saveNotice: notUsed,
  changePassword: notUsed,
  takeSignInEvents: () => Promise.resolve([]),
  acknowledgeSignInEvents: () => Promise.resolve(),
  readPasswordChangedAt: () => Promise.resolve(null),
  countOtherSessions: () => Promise.resolve(0),
  endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
  endSignIns: () => Promise.resolve(),
  checkUnlockPassword: notUsed,
};

describe('host wiring over the apparel pack', () => {
  let issuer: TestIssuer;
  const apps: INestApplication[] = [];
  const packRoots: string[] = [];

  async function adminQuery(statement: string, params: unknown[]): Promise<void> {
    const connection = new Client({ connectionString: database.adminUrl });
    await connection.connect();
    try {
      await connection.query(statement, params);
    } finally {
      await connection.end();
    }
  }

  async function makeOwner(): Promise<{ id: string; tenantId: string }> {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('MRI-T19 needs a fixture tenant');
    }
    const id = uuidv7();
    const roleId = uuidv7();
    await adminQuery(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, 'OWN-1', 'own-1', 'Owner', $1, $1)`,
      [id, tenant.id],
    );
    await adminQuery(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, 'owner', 'Owner', $3, $3)`,
      [roleId, tenant.id, id],
    );
    for (const key of registeredPermissions.map(permissionKey)) {
      await adminQuery(
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), tenant.id, roleId, key, id],
      );
    }
    await adminQuery(
      `insert into access.scope_assignment
         (id, tenant_id, user_id, role_id, level, created_by, updated_by)
       values ($1, $2, $3, $4, 'corporate', $3, $3)`,
      [uuidv7(), tenant.id, id, roleId],
    );
    return { id, tenantId: tenant.id };
  }

  /** The API over the test database, on the apparel pack or on a copy without one of its files. */
  async function startApi(withoutPackFile?: string): Promise<string> {
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const loaded = loadEnv({
      DATABASE_URL: database.appUrl,
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      IAM_BASE_URL: new URL(issuer.issuer).origin,
      IAM_API_AUDIENCE: issuer.audience,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_REDIRECT_URI: `${webOrigin}/auth/callback`,
      AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
      AUTH_WEB_ORIGIN: webOrigin,
      AUTH_SESSION_KEY: Buffer.from('local-only-session-key-32-bytes!').toString('base64'),
    });
    const env = { ...loaded, iamIssuer: issuer.issuer };
    let apparelPackRoot: string | undefined;
    if (withoutPackFile) {
      apparelPackRoot = mkdtempSync(join(tmpdir(), 'host-pack-'));
      packRoots.push(apparelPackRoot);
      cpSync(DEFAULT_APPAREL_PACK_ROOT, apparelPackRoot, { recursive: true });
      rmSync(join(apparelPackRoot, withoutPackFile));
    }
    const app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver: orgScopeResolver(database.app), identity },
        ...(apparelPackRoot ? { apparelPackRoot } : {}),
      }),
      { logger: false },
    );
    apps.push(app);
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The api did not bind a TCP port.');
    }
    return `http://127.0.0.1:${address.port}`;
  }

  async function seededOwnerToken(): Promise<{
    token: string;
    branchId: string;
    quarantineId: string;
    expectedReceiptId: string;
  }> {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const token = await issuer.issueAccessToken({
      id: owner.id,
      tenantId: owner.tenantId,
      loginId: 'OWN-1',
    });
    const quarantineId = seeded.locationIds['QUA-01'];
    const [expectedReceiptId] = seeded.expectedReceiptIds;
    if (!quarantineId || !expectedReceiptId) {
      throw new Error('RCV-T18 needs the seeded quarantine location and expected receipt');
    }
    return { token, branchId: seeded.branchId, quarantineId, expectedReceiptId };
  }

  interface Shift {
    token: string;
    branchId: string;
    businessDate: string;
    goodsReceiptId: string;
    packageIds: string[];
    expectedVersion: number;
  }

  /** Calls the API as the shift's user on the shift's branch. */
  function callerFor(baseUrl: string, shift: Pick<Shift, 'token' | 'branchId'>) {
    return async (
      method: 'GET' | 'POST',
      path: string,
      body?: unknown,
    ): Promise<{ status: number; payload: Record<string, unknown>; body: unknown }> => {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${shift.token}`,
          [BRANCH_HEADER]: shift.branchId,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const parsed = (await response.json()) as Record<string, Record<string, unknown> | undefined>;
      return { status: response.status, payload: parsed['data'] ?? {}, body: parsed };
    };
  }

  /** A setup step must succeed; a refusal names the request and the server's answer. */
  async function step(
    call: ReturnType<typeof callerFor>,
    request: { method: 'GET' | 'POST'; path: string; body?: unknown },
  ): Promise<Record<string, unknown>> {
    const result = await call(request.method, request.path, request.body);
    if (result.status >= 400) {
      throw new Error(
        `${request.method} ${request.path} answered ${result.status}: ${JSON.stringify(result.body)}`,
      );
    }
    return result.payload;
  }

  /**
   * Replaces the first seeded expected receipt with one that declares two packages of its first
   * line at 10 KGM each, submits it, and drafts a goods receipt over it into the quarantine location.
   */
  async function draftReceiptWithTwoPackages(baseUrl: string): Promise<Shift> {
    const { token, branchId, quarantineId, expectedReceiptId: firstId } = await seededOwnerToken();
    const businessDate = new Date().toISOString().slice(0, 10);
    const call = callerFor(baseUrl, { token, branchId });
    const detail = (await step(call, {
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${firstId}`,
    })) as unknown as {
      version: number;
      supplier: { id: string };
      supplierDocumentRef: string | null;
      lines: { purchaseOrderLineId: string; quantity: { value: string; unit: string } }[];
    };
    await step(call, {
      method: 'POST',
      path: `/v1/purchasing/expected-receipts/${firstId}/void`,
      body: {
        commandId: uuidv7(),
        expectedReceiptId: firstId,
        expectedVersion: detail.version,
        reason: 'Declared again with packages',
      },
    });
    const [firstLine] = detail.lines;
    if (!firstLine) {
      throw new Error('RCV-T18 needs an expected receipt line');
    }
    const halfQuantity = { value: '50', unit: firstLine.quantity.unit };
    const packages = ['PKG-000001', 'PKG-000002'].map((label) => ({
      label,
      typeKey: 'roll',
      lotCode: null,
      quantity: halfQuantity,
      netWeight: null,
      grossWeight: { value: '10', unit: 'KGM' },
      attributes: [{ code: 'actual_length', value: '120.5', unit: 'MTR', source: 'supplier' }],
    }));
    const saved = await step(call, {
      method: 'POST',
      path: '/v1/purchasing/expected-receipts',
      body: {
        commandId: uuidv7(),
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId: detail.supplier.id,
        expectedArrivalDate: businessDate,
        // A replacement keeps the supplier's document number (the void-and-replace rule).
        supplierDocumentRef: detail.supplierDocumentRef,
        vehicleRef: null,
        replaces: firstId,
        source: null,
        lines: detail.lines.map((line, index) => ({
          purchaseOrderLineId: line.purchaseOrderLineId,
          quantity: line.quantity,
          supplierLotCode: null,
          units: index === 0 ? packages : [],
        })),
      },
    });
    const expectedReceiptId = saved['expectedReceiptId'] as string;
    await step(call, {
      method: 'POST',
      path: `/v1/purchasing/expected-receipts/${expectedReceiptId}/submit`,
      body: {
        commandId: uuidv7(),
        expectedReceiptId,
        expectedVersion: saved['version'],
      },
    });
    const draft = await step(call, {
      method: 'POST',
      path: '/v1/purchasing/goods-receipts',
      body: {
        commandId: uuidv7(),
        businessDate,
        supplierId: detail.supplier.id,
        expectedReceiptId,
        deliveryNoteRef: 'DN-0001',
        vehicleRef: null,
        goodsReceiptId: null,
        expectedVersion: null,
        lines: detail.lines.map((line) => ({
          lineId: null,
          purchaseOrderLineId: line.purchaseOrderLineId,
          countedQuantity: line.quantity,
          toLocationId: quarantineId,
          lot: null,
          units: [],
          discrepancies: [],
        })),
      },
    });
    const goodsReceiptId = draft['goodsReceiptId'] as string;
    const received = await step(call, {
      method: 'GET',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/packages`,
    });
    const rows = received['rows'] as { packageId: string }[];
    return {
      token,
      branchId,
      businessDate,
      goodsReceiptId,
      packageIds: rows.map((row) => row.packageId),
      expectedVersion: draft['version'] as number,
    };
  }

  function weighBody(shift: Shift, packageId: string, reasonCode: string | null) {
    return {
      commandId: uuidv7(),
      businessDate: shift.businessDate,
      goodsReceiptId: shift.goodsReceiptId,
      packageId,
      grossWeight: { value: '9', unit: 'KGM' },
      reasonCode,
    };
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
  });

  beforeEach(async () => {
    await database.reset();
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  it('MRI-T19 TC2 an allocate over a pack without the policy file is refused as no_allocation_policy', async () => {
    const baseUrl = await startApi(ALLOCATION_POLICY_FILE);
    const { token, branchId } = await seededOwnerToken();
    const response = await fetch(`${baseUrl}/v1/inventory/allocations`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        [BRANCH_HEADER]: branchId,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        commandId: uuidv7(),
        businessDate: new Date().toISOString().slice(0, 10),
        requestLineIds: [uuidv7()],
      }),
    });
    const body = (await response.json()) as { code?: string };
    expect(body.code).toBe('no_allocation_policy');
  });

  it("MRI-T19 TC4 the allocation board summary is dated by today's UTC date", async () => {
    const baseUrl = await startApi();
    const { token, branchId } = await seededOwnerToken();
    const before = new Date().toISOString().slice(0, 10);
    const response = await fetch(`${baseUrl}/v1/inventory/allocation-board/summary`, {
      headers: { authorization: `Bearer ${token}`, [BRANCH_HEADER]: branchId },
    });
    const after = new Date().toISOString().slice(0, 10);
    const body = (await response.json()) as Record<string, { businessDate: string } | undefined>;
    expect(response.status).toBe(200);
    expect([before, after]).toContain(body['data']?.businessDate);
  });

  it('RCV-T18 TC2 a weighing over a pack without the weight file is not checked', async () => {
    const baseUrl = await startApi(PACKAGE_WEIGHT_FILE);
    const shift = await draftReceiptWithTwoPackages(baseUrl);
    const call = callerFor(baseUrl, shift);
    const [packageId] = shift.packageIds;

    const weighed = await call(
      'POST',
      `/v1/purchasing/goods-receipts/${shift.goodsReceiptId}/package-weights`,
      weighBody(shift, packageId ?? '', null),
    );

    expect(weighed.status).toBe(200);
    expect(weighed.payload['result']).toBe('not_checked');
  });

  it('RCV-T18 TC3 the inspection request of a confirmed receipt shows the package out of tolerance with the reason in English', async () => {
    const baseUrl = await startApi();
    const shift = await draftReceiptWithTwoPackages(baseUrl);
    const call = callerFor(baseUrl, shift);
    const [packageId] = shift.packageIds;
    const path = `/v1/purchasing/goods-receipts/${shift.goodsReceiptId}`;
    await call('POST', `${path}/package-weights`, weighBody(shift, packageId ?? '', 'moisture'));
    const confirmed = await call('POST', `${path}/confirm`, {
      commandId: uuidv7(),
      businessDate: shift.businessDate,
      goodsReceiptId: shift.goodsReceiptId,
      expectedVersion: shift.expectedVersion,
    });
    expect(confirmed.status).toBe(200);
    const worklist = await call('GET', '/v1/quality/worklist');
    const rows = worklist.payload['rows'] as { requestId: string; source: string }[];
    const request = rows.find((row) => row.source === 'goods_receipt');

    const findings = await call('GET', `/v1/quality/requests/${request?.requestId}/findings`);

    expect(findings.status).toBe(200);
    expect(findings.payload['rows']).toMatchObject([
      {
        packageCode: expect.any(String),
        kind: 'gross_weight',
        reason: { code: 'moisture', label: 'Moisture in the material' },
      },
    ]);
  });
});
