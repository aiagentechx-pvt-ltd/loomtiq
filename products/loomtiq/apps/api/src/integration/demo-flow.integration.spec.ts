import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import { createAccessTokenVerifier, permissionKey } from '@loomtiq/auth';
import { BRANCH_HEADER } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import {
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { IdentityDirectory } from '@loomtiq/access';
import { orgScopeResolver } from '@loomtiq/org';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';
import { NEEDED_SEED_KEYS } from '../demo/grants';
import { seedDemo } from '../demo/seed';
import { demoOpeningStock, demoRoles } from '../demo/seed-data';
import { registeredPermissions } from '../permissions';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

interface Reply {
  status: number;
  body: Record<string, unknown> & { payload?: unknown; code?: string };
}

interface StockRow {
  stockKeyId: string;
  item: { id: string; code: string };
  status: string;
  stateKey: string;
  onHand: { value: string; unit: string };
  reserved: { value: string } | null;
  location: { code: string };
}

interface LedgerEntry {
  movementType: string;
  from: { code: string; status: string };
  to: { code: string; status: string };
  quantity: { value: string };
  sourceDocument: { code: string } | null;
}

interface RequestDetail {
  materialRequestId: string;
  state: string;
  forDocument: { type: string; code: string } | null;
  neededBy: string;
  toLocation: { code: string };
  lines: {
    lineId: string;
    item: { code: string };
    requested: { value: string; unit: string };
  }[];
}

const FABRIC_CODE = 'FAB-WOV-01';

/** What the seed put in the store before the walk starts, from the seed data. */
function openingQuantityOf(itemCode: string): string {
  const line = demoOpeningStock.lines.find((row) => row.itemCode === itemCode);
  if (!line) {
    throw new Error(`The demo opens no stock of ${itemCode}.`);
  }
  return line.value;
}

function demoRoleKeys(code: string): readonly string[] {
  const role = demoRoles.find((candidate) => candidate.code === code);
  if (!role) {
    throw new Error(`The demo has no role "${code}".`);
  }
  return role.permissionKeys;
}

const identity: IdentityDirectory = {
  createLogin: () => Promise.reject(new Error('not used')),
  issueTemporaryPassword: () => Promise.reject(new Error('not used')),
  updateLogin: () => Promise.resolve(),
  discardLogin: () => Promise.resolve(),
  revokeSessions: () => Promise.resolve(),
  disableLogin: () => Promise.resolve(),
  enableLogin: () => Promise.resolve(),
  findLoginUserId: () => Promise.resolve(null),
  readPolicy: () => Promise.reject(new Error('not used')),
  savePolicy: () => Promise.reject(new Error('not used')),
  listNotices: () => Promise.reject(new Error('not used')),
  readNotice: () => Promise.reject(new Error('not used')),
  createNotice: () => Promise.reject(new Error('not used')),
  saveNotice: () => Promise.reject(new Error('not used')),
  changePassword: () => Promise.reject(new Error('not used')),
  takeSignInEvents: () => Promise.resolve([]),
  acknowledgeSignInEvents: () => Promise.resolve(),
  readPasswordChangedAt: () => Promise.resolve(null),
  countOtherSessions: () => Promise.resolve(0),
  endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
  endSignIns: () => Promise.resolve(),
  checkUnlockPassword: () => Promise.reject(new Error('not used')),
};

describe('HOST-2 demo seed and end-to-end flow', () => {
  let app: INestApplication;
  let baseUrl: string;
  let issuer: TestIssuer;
  let scope: ScopeResolver;

  function demoTenant(): SeededTenant {
    const [tenant] = database.fixture.tenants;
    if (!tenant) {
      throw new Error('HOST-2 needs a fixture tenant');
    }
    return tenant;
  }

  async function adminRows<T extends Record<string, unknown>>(
    statement: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const connection = new Client({ connectionString: database.adminUrl });
    await connection.connect();
    try {
      const result = await connection.query(statement, params);
      return result.rows as T[];
    } finally {
      await connection.end();
    }
  }

  async function makeOwner(): Promise<{ id: string; tenantId: string }> {
    const tenant = demoTenant();
    const id = uuidv7();
    const roleId = uuidv7();
    await adminRows(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, tenant.id, 'DEMO-OWN', 'Demo owner'],
    );
    await adminRows(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, 'owner', 'Owner', $3, $3)`,
      [roleId, tenant.id, id],
    );
    for (const key of registeredPermissions.map(permissionKey)) {
      await adminRows(
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), tenant.id, roleId, key, id],
      );
    }
    await adminRows(
      `insert into access.scope_assignment
         (id, tenant_id, user_id, role_id, level, created_by, updated_by)
       values ($1, $2, $3, $4, 'corporate', $3, $3)`,
      [uuidv7(), tenant.id, id, roleId],
    );
    return { id, tenantId: tenant.id };
  }

  async function makeUser(
    code: string,
    keys: readonly string[],
    branchId: string,
  ): Promise<{ id: string; token: () => Promise<string> }> {
    const tenant = demoTenant();
    const id = uuidv7();
    const roleId = uuidv7();
    await adminRows(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, tenant.id, code, `Name of ${code}`],
    );
    await adminRows(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, $3, $3, $4, $4)`,
      [roleId, tenant.id, `role-${code}`, id],
    );
    for (const key of keys) {
      await adminRows(
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), tenant.id, roleId, key, id],
      );
    }
    await adminRows(
      `insert into access.scope_assignment
         (id, tenant_id, user_id, role_id, level, branch_id, created_by, updated_by)
       values ($1, $2, $3, $4, 'branch', $5, $3, $3)`,
      [uuidv7(), tenant.id, id, roleId, branchId],
    );
    return {
      id,
      token: () => issuer.issueAccessToken({ id, tenantId: tenant.id, loginId: code }),
    };
  }

  async function call(input: {
    method: string;
    path: string;
    bearer: string;
    branch?: string;
    body?: unknown;
  }): Promise<Reply> {
    const response = await fetch(`${baseUrl}${input.path}`, {
      method: input.method,
      headers: {
        authorization: `Bearer ${input.bearer}`,
        ...(input.branch === undefined ? {} : { [BRANCH_HEADER]: input.branch }),
        ...(input.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
    });
    const text = await response.text();
    if (!text) {
      return { status: response.status, body: {} };
    }
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const payload = parsed['data'];
    const rest = { ...parsed };
    delete rest['data'];
    return {
      status: response.status,
      body: {
        ...rest,
        ...(payload === undefined ? {} : { payload }),
        ...(typeof parsed.code === 'string' ? { code: parsed.code } : {}),
      },
    };
  }

  beforeAll(async () => {
    scope = orgScopeResolver(database.app);
    issuer = await createTestIssuer();
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const env: AppEnv = {
      PORT: 0,
      NODE_ENV: 'development',
      DATABASE_URL: database.appUrl,
      iamIssuer: issuer.issuer,
      IAM_BASE_URL: new URL(issuer.issuer).origin,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_API_AUDIENCE: issuer.audience,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_WEB_ORIGIN: webOrigin,
      AUTH_REDIRECT_URI: `${webOrigin}/auth/callback`,
      AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
    };
    app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver: scope, identity },
      }),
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
  });

  afterAll(async () => {
    await app.close();
  });

  it('HOST-2 TC1 and TC4: seedDemo creates the demo and refuses a second run', async () => {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: scope,
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });

    const branches = await adminRows<{ code: string }>('select code from org.branch where tenant_id = $1', [
      owner.tenantId,
    ]);
    expect(branches.map((row) => row.code)).toEqual(['SAVAR-1']);

    const items = await adminRows<{ code: string; inspection: boolean | null }>(
      `select i.code, p.inspection_required as inspection
         from master_data.item i
         left join inventory.tracking_policy p on p.item_id = i.id
        where i.tenant_id = $1
        order by i.code`,
      [owner.tenantId],
    );
    expect(items).toHaveLength(5);
    expect(items.filter((row) => row.inspection === true).map((row) => row.code).sort()).toEqual([
      'FAB-WOV-01',
      'THR-POLY-01',
    ]);

    const locations = await adminRows<{ code: string; location_type: string }>(
      'select code, location_type from inventory.location where tenant_id = $1 order by code',
      [owner.tenantId],
    );
    // `opening` is inventory's virtual source, made by the seed's opening balance (MRI-T20).
    // Sorted here, not by the database: collations order lower case differently.
    expect(locations.map((row) => row.code).sort()).toEqual([
      'PRD-01',
      'QUA-01',
      'RCV-01',
      'STO-A1',
      'opening',
    ]);
    expect(locations.find((row) => row.code === 'QUA-01')?.location_type).toBe('quality'); // PUR-T11 TC1

    const parties = await adminRows<{ code: string }>(
      'select code from master_data.party where tenant_id = $1',
      [owner.tenantId],
    );
    expect(parties.map((row) => row.code).sort()).toEqual(['SUP-BG-01', 'SUP-BG-02', 'SUP-BG-03']); // DEMO-T01 TC1

    const terms = await adminRows<{
      supplier_code: string;
      branch_id: string;
      free_minutes: number;
      rate_amount: string;
      rate_currency: string;
    }>(
      `select p.code as supplier_code, t.branch_id, t.free_minutes, t.rate_amount::text, t.rate_currency
         from purchasing.supplier_waiting_terms t
         join master_data.party p on p.id = t.supplier_id
        where t.tenant_id = $1`,
      [owner.tenantId],
    );
    expect(terms).toHaveLength(1); // PUR-T37 TC1
    expect(terms[0]).toMatchObject({
      supplier_code: 'SUP-BG-01',
      branch_id: seeded.branchId,
      free_minutes: 5,
      rate_currency: 'BDT',
    });
    expect(compareDecimal(terms[0]?.rate_amount ?? '', '600')).toBe(0);

    const orders = await adminRows<{ status: string }>(
      'select status from purchasing.purchase_order where tenant_id = $1',
      [owner.tenantId],
    );
    expect(orders).toHaveLength(3); // DEMO-T01 TC2
    expect(orders.every((row) => row.status === 'confirmed')).toBe(true);

    const receipts = await adminRows<{ status: string }>(
      'select status from purchasing.expected_receipt where tenant_id = $1',
      [owner.tenantId],
    );
    expect(receipts).toHaveLength(2);
    expect(receipts.every((row) => row.status === 'submitted')).toBe(true);

    const orderLinesWithoutReceipt = await adminRows<{ lines: string }>(
      `select count(*)::text as lines
         from purchasing.purchase_order_line pol
         join purchasing.purchase_order po on po.id = pol.purchase_order_id
        where po.tenant_id = $1
          and not exists (
            select 1 from purchasing.expected_receipt_line erl
             where erl.purchase_order_line_id = pol.id
          )`,
      [owner.tenantId],
    );
    expect(orderLinesWithoutReceipt[0]?.lines).toBe('3'); // DEMO-T01 TC2: the third order's lines

    const copies = await adminRows<{ id: string }>(
      'select id from inventory.item_copy where tenant_id = $1',
      [owner.tenantId],
    );
    expect(copies).toHaveLength(5);

    await expect(
      seedDemo({
        db: database.app,
        resolver: scope,
        tenantId: owner.tenantId,
        userId: owner.id,
        granted: new Set([...NEEDED_SEED_KEYS, ...registeredPermissions.map(permissionKey)]),
      }),
    ).rejects.toThrow(/already has items/);

    const itemsAgain = await adminRows<{ n: string }>(
      'select count(*)::text as n from master_data.item where tenant_id = $1',
      [owner.tenantId],
    );
    expect(itemsAgain[0]?.n).toBe('5');
    const locationsAgain = await adminRows<{ n: string }>(
      'select count(*)::text as n from inventory.location where tenant_id = $1 and code = $2',
      [owner.tenantId, 'QUA-01'],
    );
    expect(locationsAgain[0]?.n).toBe('1'); // PUR-T11 TC2
    expect(seeded.expectedReceiptIds).toHaveLength(2);
  });

  it('DEMO-T02 TC1, TC2, TC5: the seed makes the demo roles, active, with their keys and no users', async () => {
    const owner = await makeOwner();
    const usersBefore = await adminRows<{ n: string }>(
      'select count(*)::text as n from access.app_user where tenant_id = $1',
      [owner.tenantId],
    );
    await seedDemo({
      db: database.app,
      resolver: scope,
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });

    const roles = await adminRows<{ id: string; code: string; active: boolean }>(
      'select id, code, active from access.role where tenant_id = $1 and code = any($2)',
      [owner.tenantId, demoRoles.map((role) => role.code)],
    );
    expect(roles).toHaveLength(demoRoles.length);
    expect(roles.every((role) => role.active)).toBe(true);
    for (const demoRole of demoRoles) {
      const saved = roles.find((role) => role.code === demoRole.code);
      const grants = await adminRows<{ permission_key: string }>(
        'select permission_key from access.role_permission where tenant_id = $1 and role_id = $2',
        [owner.tenantId, saved?.id],
      );
      expect(grants.map((grant) => grant.permission_key).sort()).toEqual(
        [...demoRole.permissionKeys].sort(),
      );
    }

    const usersAfter = await adminRows<{ n: string }>(
      'select count(*)::text as n from access.app_user where tenant_id = $1',
      [owner.tenantId],
    );
    expect(usersAfter[0]?.n).toBe(usersBefore[0]?.n);
  });

  it('HOST-2 TC5–TC8: HTTP demo flow posts to the real ledger', async () => {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: scope,
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });

    const clerkKeys = [
      'purchasing.expected-receipt.view',
      'purchasing.purchase-order.view',
      'purchasing.goods-receipt.save',
      'purchasing.goods-receipt.view',
      'inventory.receipt.save',
      'inventory.stock.view',
      'inventory.ledger.view',
      'quality.request.view',
      'quality.request.save',
      'quality.disposition.save',
    ];
    const inspectorKeys = [...clerkKeys, 'inventory.status-change.save'];
    const clerk = await makeUser('CLERK-1', clerkKeys, seeded.branchId);
    const inspector = await makeUser('INSP-1', inspectorKeys, seeded.branchId);
    const clerkToken = await clerk.token();
    const inspectorToken = await inspector.token();
    const branch = seeded.branchId;
    // Every demo receipt goes into quarantine (plan #61 Q1), so its inspection request starts ready (#75).
    const quarantineId = seeded.locationIds['QUA-01'];
    if (!quarantineId) {
      throw new Error('Quarantine location QUA-01 is missing.');
    }

    const board = await call({ method: 'GET', path: '/v1/purchasing/inbound-board', bearer: clerkToken,  branch });
    expect(board.status).toBe(200);
    const boardRows = (board.body.payload as { rows: { expectedReceiptId: string; stage: string }[] })
      .rows;
    expect(boardRows).toHaveLength(2);
    expect(boardRows.every((row) => row.stage === 'expected')).toBe(true);

    const firstReceiptId = seeded.expectedReceiptIds[0];
    if (!firstReceiptId) {
      throw new Error('Expected receipt is missing.');
    }
    const receipt = await call({
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${firstReceiptId}`,
      bearer: clerkToken,
      branch,
    });
    expect(receipt.status).toBe(200);
    const receiptData = receipt.body.payload as {
      supplier: { id: string };
      lines: {
        purchaseOrderLineId: string;
        quantity: { value: string; unit: string };
      }[];
    };
    const purchaseOrderId = seeded.purchaseOrderIds[0];
    if (!purchaseOrderId) {
      throw new Error('Purchase order is missing.');
    }
    const order = await call({
      method: 'GET',
      path: `/v1/purchasing/purchase-orders/${purchaseOrderId}`,
      bearer: clerkToken,
      branch,
    });
    expect(order.status).toBe(200);

    const confirmCommandId = uuidv7();
    const draft = await call({ method: 'POST', path: '/v1/purchasing/goods-receipts', bearer: clerkToken, 
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        supplierId: receiptData.supplier.id,
        expectedReceiptId: firstReceiptId,
        deliveryNoteRef: 'DN-DEMO-1',
        vehicleRef: null,
        goodsReceiptId: null,
        expectedVersion: null,
        lines: receiptData.lines.map((line) => ({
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
    expect(draft.status).toBe(200);
    const draftData = draft.body.payload as { goodsReceiptId: string; version: number };
    const confirmed = await call({
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${draftData.goodsReceiptId}/confirm`,
      bearer: clerkToken,
      branch,
      body: {
        commandId: confirmCommandId,
        businessDate: seeded.businessDate,
        goodsReceiptId: draftData.goodsReceiptId,
        expectedVersion: draftData.version,
      },
    });
    expect(confirmed.status).toBe(200);
    const confirmedData = confirmed.body.payload as {
      status: string;
      movementId: string | null;
      goodsReceiptId: string;
    };
    expect(confirmedData.status).toBe('confirmed');
    expect(confirmedData.movementId).toBeTruthy();

    const stock = await call({ method: 'GET', path: '/v1/inventory/stock', bearer: clerkToken,  branch });
    expect(stock.status).toBe(200);
    const stockRows = (
      stock.body.payload as {
        rows: {
          stockKeyId: string;
          item: { code: string };
          status: string;
          statusReason: string | null;
          stateKey: string;
          onHand: { value: string; unit: string };
          location: { code: string; type: string };
        }[];
      }
    ).rows;
    // The seed's opening stock sits in STO-A1; this walk follows what the receipt put in QUA-01.
    const received = stockRows.filter((row) => row.location.code === 'QUA-01');
    const fabric = received.find((row) => row.item.code === 'FAB-WOV-01');
    const buttons = received.find((row) => row.item.code === 'BTN-SHELL-01');
    expect(fabric).toMatchObject({
      status: 'quality_hold',
      stateKey: 'qc_pending',
      onHand: { value: '100', unit: 'MTR' },
    });
    expect(buttons).toMatchObject({
      status: 'available',
      // Received into quarantine (plan #61 Q1): the apparel pack names available stock there `quarantine`.
      stateKey: 'quarantine',
    });
    expect(stockRows.every((row) => row.location.type !== 'supplier')).toBe(true);

    const worklist = await call({ method: 'GET', path: '/v1/quality/worklist', bearer: clerkToken,  branch });
    expect(worklist.status).toBe(200);
    const requests = (
      worklist.body.payload as {
        rows: {
          requestId: string;
          state: string;
          item: { code: string };
          lot: { code: string; quantity: { value: string; unit: string } };
          version: number;
        }[];
      }
    ).rows;
    expect(requests.length).toBeGreaterThanOrEqual(1);
    const fabricRequest = requests.find((row) => row.item.code === 'FAB-WOV-01');
    expect(fabricRequest).toMatchObject({ state: 'ready' });
    if (!fabricRequest || !fabric) {
      throw new Error('Fabric inspection request or stock is missing.');
    }

    const releaseCommandId = uuidv7();
    const released = await call({ method: 'POST', path: `/v1/quality/requests/${fabricRequest.requestId}/disposition`, bearer: inspectorToken, 
        branch,
        body: {
          commandId: releaseCommandId,
          requestId: fabricRequest.requestId,
          expectedRequestVersion: fabricRequest.version,
          action: 'release',
          reason: null,
        },
      });
    expect(released.status).toBe(200);

    const stockAfter = await call({ method: 'GET', path: '/v1/inventory/stock', bearer: clerkToken,  branch });
    const fabricAfter = (
      stockAfter.body.payload as {
        rows: { item: { code: string }; status: string; location: { code: string } }[];
      }
    ).rows.find((row) => row.item.code === 'FAB-WOV-01' && row.location.code === 'QUA-01');
    expect(fabricAfter?.status).toBe('available');

    const ledger = await call({ method: 'GET', path: `/v1/inventory/ledger?stockKeyId=${fabric.stockKeyId}`, bearer: clerkToken,  branch });
    expect(ledger.status).toBe(200);
    const ledgerRows = (ledger.body.payload as { rows: { movementType: string }[] }).rows;
    expect(ledgerRows.some((row) => row.movementType === 'receipt')).toBe(true);
    expect(ledgerRows.some((row) => row.movementType === 'status_change')).toBe(true);

    // TC6: ledger in − out equals balance per stock key.
    const allStock = (
      (await call({ method: 'GET', path: '/v1/inventory/stock', bearer: clerkToken,  branch })).body.payload as {
        rows: {
          stockKeyId: string;
          item: { id: string };
          onHand: { value: string };
        }[];
      }
    ).rows;
    for (const row of allStock) {
      const page = await call({ method: 'GET', path: `/v1/inventory/ledger?stockKeyId=${row.stockKeyId}`, bearer: clerkToken,  branch });
      const lines = (page.body.payload as { rows: { quantity: { value: string } }[] }).rows;
      const balance = lines.reduce((sum, line) => sum + Number(line.quantity.value), 0);
      expect(balance.toFixed(6)).toBe(Number(row.onHand.value).toFixed(6));
    }

    // TC7: replaying confirm and release with the same command ids is idempotent.
    const confirmAgain = await call({ method: 'POST', path: `/v1/purchasing/goods-receipts/${draftData.goodsReceiptId}/confirm`, bearer: clerkToken, 
        branch,
        body: {
          commandId: confirmCommandId,
          businessDate: seeded.businessDate,
          goodsReceiptId: draftData.goodsReceiptId,
          expectedVersion: draftData.version,
        },
      });
    expect(confirmAgain.status).toBe(200);
    expect(confirmAgain.body.payload).toEqual(confirmed.body.payload);

    const releaseAgain = await call({ method: 'POST', path: `/v1/quality/requests/${fabricRequest.requestId}/disposition`, bearer: inspectorToken, 
        branch,
        body: {
          commandId: releaseCommandId,
          requestId: fabricRequest.requestId,
          expectedRequestVersion: fabricRequest.version,
          action: 'release',
          reason: null,
        },
      });
    expect(releaseAgain.status).toBe(200);
    expect(releaseAgain.body.payload).toEqual(released.body.payload);

    // TC8 + TC5.7: clerk confirms the second GRN, cannot release; inspector rejects.
    const secondReceiptId = seeded.expectedReceiptIds[1];
    if (!secondReceiptId) {
      throw new Error('Second expected receipt is missing.');
    }
    const second = await call({ method: 'GET', path: `/v1/purchasing/expected-receipts/${secondReceiptId}`, bearer: clerkToken,  branch });
    const secondData = second.body.payload as {
      supplier: { id: string };
      lines: { purchaseOrderLineId: string; quantity: { value: string; unit: string } }[];
    };
    const secondDraft = await call({ method: 'POST', path: '/v1/purchasing/goods-receipts', bearer: clerkToken, 
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        supplierId: secondData.supplier.id,
        expectedReceiptId: secondReceiptId,
        deliveryNoteRef: 'DN-DEMO-2',
        vehicleRef: null,
        goodsReceiptId: null,
        expectedVersion: null,
        lines: secondData.lines.map((line) => ({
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
    expect(secondDraft.status).toBe(200);
    const secondDraftData = secondDraft.body.payload as { goodsReceiptId: string; version: number };
    const secondConfirm = await call({ method: 'POST', path: `/v1/purchasing/goods-receipts/${secondDraftData.goodsReceiptId}/confirm`, bearer: clerkToken, 
        branch,
        body: {
          commandId: uuidv7(),
          businessDate: seeded.businessDate,
          goodsReceiptId: secondDraftData.goodsReceiptId,
          expectedVersion: secondDraftData.version,
        },
      });
    expect(secondConfirm.status).toBe(200);

    const openWork = await call({ method: 'GET', path: '/v1/quality/worklist', bearer: clerkToken,  branch });
    const threadRequest = (
      openWork.body.payload as {
        rows: { requestId: string; state: string; version: number; item: { code: string } }[];
      }
    ).rows.find((row) => row.item.code === 'THR-POLY-01' && row.state === 'ready');
    expect(threadRequest).toBeDefined();
    if (!threadRequest) {
      throw new Error('No open thread inspection request.');
    }
    const refused = await call({ method: 'POST', path: `/v1/quality/requests/${threadRequest.requestId}/disposition`, bearer: clerkToken, 
        branch,
        body: {
          commandId: uuidv7(),
          requestId: threadRequest.requestId,
          expectedRequestVersion: threadRequest.version,
          action: 'release',
          reason: null,
        },
      });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('AUTH-005');

    const rejected = await call({ method: 'POST', path: `/v1/quality/requests/${threadRequest.requestId}/disposition`, bearer: inspectorToken, 
        branch,
        body: {
          commandId: uuidv7(),
          requestId: threadRequest.requestId,
          expectedRequestVersion: threadRequest.version,
          action: 'reject',
          reason: 'Broken filaments',
        },
      });
    expect(rejected.status).toBe(200);
    const stockRejected = await call({ method: 'GET', path: '/v1/inventory/stock', bearer: clerkToken,  branch });
    const thread = (
      stockRejected.body.payload as {
        rows: {
          item: { code: string };
          status: string;
          statusReason: string | null;
          stateKey: string;
        }[];
      }
    ).rows.find((row) => row.item.code === 'THR-POLY-01');
    expect(thread).toMatchObject({
      status: 'blocked',
      statusReason: 'rejected',
      stateKey: 'rejected',
    });
  });

  async function startShift() {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: scope,
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const clerk = await makeUser('CLERK-1', demoRoleKeys('receiving-clerk'), seeded.branchId);
    const inspector = await makeUser('INSP-1', demoRoleKeys('quality-inspector'), seeded.branchId);
    const storekeeper = await makeUser('STORE-1', demoRoleKeys('storekeeper'), seeded.branchId);
    const inCharge = await makeUser('INCH-1', demoRoleKeys('store-in-charge'), seeded.branchId);
    return {
      seeded,
      branch: seeded.branchId,
      clerkToken: await clerk.token(),
      inspectorToken: await inspector.token(),
      storekeeperToken: await storekeeper.token(),
      inChargeToken: await inCharge.token(),
    };
  }

  type Shift = Awaited<ReturnType<typeof startShift>>;

  function locationIdOf(shift: Shift, code: string): string {
    const id = shift.seeded.locationIds[code];
    if (!id) {
      throw new Error(`Location ${code} is missing.`);
    }
    return id;
  }

  /** A draft receipt for the first expected receipt: the fabric to QUA-01, the rest to RCV-01. */
  async function draftFirstExpectedReceipt(
    shift: Shift,
    bearer: string,
  ): Promise<{ goodsReceiptId: string; version: number }> {
    const { seeded, branch } = shift;
    const expectedReceiptId = seeded.expectedReceiptIds[0];
    if (!expectedReceiptId) {
      throw new Error('Expected receipt is missing.');
    }
    const expected = await call({
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${expectedReceiptId}`,
      bearer,
      branch,
    });
    const detail = expected.body.payload as {
      supplier: { id: string };
      lines: {
        purchaseOrderLineId: string;
        item: { code: string };
        quantity: { value: string; unit: string };
      }[];
    };
    const draft = await call({
      method: 'POST',
      path: '/v1/purchasing/goods-receipts',
      bearer,
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        supplierId: detail.supplier.id,
        expectedReceiptId,
        deliveryNoteRef: 'DN-DEMO-PUTAWAY',
        vehicleRef: null,
        goodsReceiptId: null,
        expectedVersion: null,
        lines: detail.lines.map((line) => ({
          lineId: null,
          purchaseOrderLineId: line.purchaseOrderLineId,
          countedQuantity: line.quantity,
          toLocationId: locationIdOf(shift, line.item.code === FABRIC_CODE ? 'QUA-01' : 'RCV-01'),
          lot: null,
          units: [],
          discrepancies: [],
        })),
      },
    });
    expect(draft.status).toBe(200);
    return draft.body.payload as { goodsReceiptId: string; version: number };
  }

  /** The clerk confirms the first expected receipt: the fabric to QUA-01, the rest to RCV-01. */
  async function receiveFabricIntoQuarantine(shift: Shift): Promise<void> {
    const { seeded, branch, clerkToken } = shift;
    const { goodsReceiptId, version } = await draftFirstExpectedReceipt(shift, clerkToken);
    const confirmed = await call({
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/confirm`,
      bearer: clerkToken,
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        goodsReceiptId,
        expectedVersion: version,
      },
    });
    expect(confirmed.status).toBe(200);
  }

  async function releaseFabric(shift: Shift): Promise<void> {
    const { branch, clerkToken, inspectorToken } = shift;
    const worklist = await call({
      method: 'GET',
      path: '/v1/quality/worklist',
      bearer: clerkToken,
      branch,
    });
    const request = (
      worklist.body.payload as {
        rows: { requestId: string; state: string; version: number; item: { code: string } }[];
      }
    ).rows.find((row) => row.item.code === FABRIC_CODE && row.state === 'ready');
    if (!request) {
      throw new Error('No ready inspection request for the fabric.');
    }
    const released = await call({
      method: 'POST',
      path: `/v1/quality/requests/${request.requestId}/disposition`,
      bearer: inspectorToken,
      branch,
      body: {
        commandId: uuidv7(),
        requestId: request.requestId,
        expectedRequestVersion: request.version,
        action: 'release',
        reason: null,
      },
    });
    expect(released.status).toBe(200);
  }

  /** The fabric rows at one place with stock in them: a key emptied by a status change or a move may still be listed. */
  async function readFabricStock(shift: Shift, locationCode: string): Promise<StockRow[]> {
    const stock = await call({
      method: 'GET',
      path: '/v1/inventory/stock',
      bearer: shift.storekeeperToken,
      branch: shift.branch,
    });
    expect(stock.status).toBe(200);
    return (stock.body.payload as { rows: StockRow[] }).rows.filter(
      (row) =>
        row.item.code === FABRIC_CODE &&
        row.location.code === locationCode &&
        compareDecimal(row.onHand.value, '0') !== 0,
    );
  }

  function putAwayCall(
    shift: Shift,
    put: { bearer: string; stockKeyId: string; commandId: string },
  ) {
    const { bearer, stockKeyId, commandId } = put;
    return call({
      method: 'POST',
      path: '/v1/inventory/movements/put-away',
      bearer,
      branch: shift.branch,
      body: {
        commandId,
        businessDate: shift.seeded.businessDate,
        lines: [
          {
            stockKeyId,
            quantity: { value: '100', unit: 'MTR' },
            toLocationId: locationIdOf(shift, 'STO-A1'),
          },
        ],
      },
    });
  }

  /** In minus out at one place and status, from the ledger lines of one item. */
  function ledgerBalance(entries: LedgerEntry[], place: { code: string; status: string }): string {
    const at = (end: { code: string; status: string }) =>
      end.code === place.code && end.status === place.status;
    return entries.reduce((balance, entry) => {
      const withIn = at(entry.to) ? addDecimal(balance, entry.quantity.value) : balance;
      return at(entry.from) ? subtractDecimal(withIn, entry.quantity.value) : withIn;
    }, '0');
  }

  it('DEMO-T03 TC1-TC5: the fabric is received into quarantine, released and put away to the store', async () => {
    const shift = await startShift();
    const { storekeeperToken } = shift;
    const openingFabric = openingQuantityOf(FABRIC_CODE);

    await receiveFabricIntoQuarantine(shift);
    const held = await readFabricStock(shift, 'QUA-01');
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({
      location: { code: 'QUA-01' },
      stateKey: 'qc_pending',
      onHand: { value: '100', unit: 'MTR' },
    }); // TC1

    await releaseFabric(shift);
    const [releasedRow, ...otherReleased] = await readFabricStock(shift, 'QUA-01');
    expect(otherReleased).toHaveLength(0);
    expect(releasedRow).toMatchObject({
      status: 'available',
      location: { code: 'QUA-01' },
      onHand: { value: '100', unit: 'MTR' },
    }); // TC2
    if (!releasedRow) {
      throw new Error('No released fabric stock to put away.');
    }

    const commandId = uuidv7();
    const put = { bearer: storekeeperToken, stockKeyId: releasedRow.stockKeyId, commandId };
    const putAway = await putAwayCall(shift, put);
    expect(putAway.status).toBe(200);
    const stored = await readFabricStock(shift, 'STO-A1');
    expect(stored[0]).toMatchObject({ status: 'available', location: { code: 'STO-A1' } });
    // The seed's 120 opening metres were already in the store: the 100 put away come on top.
    expect(stored.reduce((total, row) => addDecimal(total, row.onHand.value), '0')).toBe(
      addDecimal(openingFabric, '100'),
    ); // TC3

    const ledger = await call({
      method: 'GET',
      path: `/v1/inventory/ledger?itemId=${releasedRow.item.id}`,
      bearer: storekeeperToken,
      branch: shift.branch,
    });
    const entries = (ledger.body.payload as { rows: LedgerEntry[] }).rows;
    expect(entries.map((entry) => entry.movementType).sort()).toEqual([
      'opening_balance',
      'put_away',
      'receipt',
      'status_change',
    ]); // TC4
    expect(ledgerBalance(entries, { code: 'STO-A1', status: 'available' })).toBe(
      addDecimal(openingFabric, '100'),
    );
    expect(ledgerBalance(entries, { code: 'QUA-01', status: 'available' })).toBe('0');
    expect(ledgerBalance(entries, { code: 'QUA-01', status: 'quality_hold' })).toBe('0');

    const putAwayAgain = await putAwayCall(shift, put);
    expect(putAwayAgain.status).toBe(200);
    expect(putAwayAgain.body.payload).toEqual(putAway.body.payload);
    expect(await readFabricStock(shift, 'STO-A1')).toEqual(stored); // TC5
  });

  it('DEMO-T05 TC2: a user holding only the gate guard role records a gate-in and reads the on-site list', async () => {
    const { seeded, branch } = await startShift();
    const guard = await makeUser('GUARD-1', demoRoleKeys('gate-guard'), branch);
    const bearer = await guard.token();

    const gateIn = await call({
      method: 'POST',
      path: '/v1/gate/visits',
      bearer,
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        vehicleRef: 'DHAKA-METRO-11-4455',
        driverName: 'Demo driver',
        expectedReceiptIds: [seeded.expectedReceiptIds[0]],
      },
    });
    expect(gateIn.status).toBe(200);
    const { gateVisitId } = gateIn.body.payload as { gateVisitId: string };

    const onSite = await call({ method: 'GET', path: '/v1/gate/visits/on-site', bearer, branch });
    expect(onSite.status).toBe(200);
    expect(JSON.stringify(onSite.body.payload)).toContain(gateVisitId);
  });

  it('PUR-T37 TC3: gate-in, an unloading start and a confirm leave one zero-charge row for the visit', async () => {
    const shift = await startShift();
    const { seeded, branch } = shift;
    const yard = await makeUser('YARD-1', registeredPermissions.map(permissionKey), branch);
    const bearer = await yard.token();
    const expectedReceiptId = seeded.expectedReceiptIds[0];

    const gateIn = await call({
      method: 'POST',
      path: '/v1/gate/visits',
      bearer,
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        vehicleRef: 'DHAKA-METRO-11-2233',
        driverName: 'Demo driver',
        expectedReceiptIds: [expectedReceiptId],
      },
    });
    expect(gateIn.status).toBe(200);
    const { gateVisitId } = gateIn.body.payload as { gateVisitId: string };

    const { goodsReceiptId, version } = await draftFirstExpectedReceipt(shift, bearer);
    const started = await call({
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/unloading`,
      bearer,
      branch,
      body: { commandId: uuidv7(), goodsReceiptId, action: 'start', reason: null },
    });
    expect(started.status).toBe(200);
    // Confirm refuses while the unloading timer runs (PUR-T14), so the clerk completes it first.
    const completed = await call({
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/unloading`,
      bearer,
      branch,
      body: { commandId: uuidv7(), goodsReceiptId, action: 'complete', reason: null },
    });
    expect(completed.status).toBe(200);
    const confirmed = await call({
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${goodsReceiptId}/confirm`,
      bearer,
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        goodsReceiptId,
        expectedVersion: version,
      },
    });
    expect(confirmed.status).toBe(200);

    const charges = await adminRows<{
      gate_visit_id: string;
      goods_receipt_id: string;
      free_minutes: number;
      chargeable_minutes: number;
      amount_amount: string;
      amount_currency: string;
    }>(
      `select gate_visit_id, goods_receipt_id, free_minutes, chargeable_minutes,
              amount_amount::text, amount_currency
         from purchasing.goods_receipt_waiting_charge
        where tenant_id = $1`,
      [seeded.tenantId],
    );
    expect(charges).toHaveLength(1);
    expect(charges[0]).toMatchObject({
      gate_visit_id: gateVisitId,
      goods_receipt_id: goodsReceiptId,
      free_minutes: 5,
      chargeable_minutes: 0,
      amount_currency: 'BDT',
    });
    expect(compareDecimal(charges[0]?.amount_amount ?? '', '0')).toBe(0);
  });

  it('DEMO-T03 TC6: the clerk cannot put away and the storekeeper cannot receive', async () => {
    const shift = await startShift();
    const { branch, clerkToken, storekeeperToken } = shift;

    const clerkPutAway = await putAwayCall(shift, {
      bearer: clerkToken,
      stockKeyId: uuidv7(),
      commandId: uuidv7(),
    });
    expect(clerkPutAway.status).toBe(403);

    const storekeeperReceipt = await call({
      method: 'POST',
      path: '/v1/purchasing/goods-receipts',
      bearer: storekeeperToken,
      branch,
      body: {},
    });
    expect(storekeeperReceipt.status).toBe(403);
  });

  async function readRequest(shift: Shift, number: string): Promise<RequestDetail> {
    const list = await call({
      method: 'GET',
      path: '/v1/inventory/material-requests',
      bearer: shift.inChargeToken,
      branch: shift.branch,
    });
    expect(list.status).toBe(200);
    const row = (list.body.payload as { rows: { materialRequestId: string; number: string }[] }).rows.find(
      (candidate) => candidate.number === number,
    );
    if (!row) {
      throw new Error(`Material request ${number} is missing.`);
    }
    const detail = await call({
      method: 'GET',
      path: `/v1/inventory/material-requests/${row.materialRequestId}`,
      bearer: shift.inChargeToken,
      branch: shift.branch,
    });
    expect(detail.status).toBe(200);
    return detail.body.payload as RequestDetail;
  }

  async function readStock(shift: Shift, bearer: string): Promise<StockRow[]> {
    const stock = await call({ method: 'GET', path: '/v1/inventory/stock', bearer, branch: shift.branch });
    expect(stock.status).toBe(200);
    return (stock.body.payload as { rows: StockRow[] }).rows;
  }

  function stockAt(rows: StockRow[], at: { itemCode: string; locationCode: string }): StockRow {
    const found = rows.find(
      (row) => row.item.code === at.itemCode && row.location.code === at.locationCode,
    );
    if (!found) {
      throw new Error(`No ${at.itemCode} stock at ${at.locationCode}.`);
    }
    return found;
  }

  it('MRI-T20 TC1: a fresh seed has the cutting floor, the opening stock, two open requests and the store roles', async () => {
    const shift = await startShift();
    const { seeded } = shift;
    expect(seeded.materialRequestIds).toHaveLength(2);

    const places = await adminRows<{ location_type: string }>(
      'select location_type from inventory.location where tenant_id = $1 and code = $2',
      [demoTenant().id, 'PRD-01'],
    );
    expect(places.map((row) => row.location_type)).toEqual(['production']);

    const rows = await readStock(shift, shift.storekeeperToken);
    for (const line of demoOpeningStock.lines) {
      const held = stockAt(rows, { itemCode: line.itemCode, locationCode: demoOpeningStock.locationCode });
      expect(compareDecimal(held.onHand.value, line.value)).toBe(0);
      expect(held.status).toBe('available');
    }

    const first = await readRequest(shift, 'MR-00001');
    expect(first).toMatchObject({
      state: 'open',
      forDocument: { type: 'cut_order', code: 'CO-1001' },
      neededBy: addDaysToBusinessDate(seeded.businessDate, 1),
      toLocation: { code: 'PRD-01' },
    });
    expect(first.lines.map((line) => line.item.code)).toEqual(['FAB-WOV-01', 'BTN-SHELL-01']);
    const second = await readRequest(shift, 'MR-00002');
    expect(second).toMatchObject({
      state: 'open',
      forDocument: { type: 'cut_order', code: 'CO-1002' },
      neededBy: addDaysToBusinessDate(seeded.businessDate, 3),
    });
    expect(second.lines.map((line) => line.item.code)).toEqual(['ZIP-NYL-01', 'THR-POLY-01']);

    const roles = await adminRows<{ code: string }>(
      'select code from access.role where tenant_id = $1 and code in ($2, $3)',
      [demoTenant().id, 'store-in-charge', 'storekeeper'],
    );
    expect(roles.map((row) => row.code).sort()).toEqual(['store-in-charge', 'storekeeper']);
  });

  it('MRI-T20 TC3: the board after seeding shows the first request coverable and the second short', async () => {
    const shift = await startShift();
    const board = await call({
      method: 'GET',
      path: '/v1/inventory/allocation-board',
      bearer: shift.inChargeToken,
      branch: shift.branch,
    });
    expect(board.status).toBe(200);
    const rows = (board.body.payload as { rows: { number: string; item: { code: string }; coverage: string }[] })
      .rows;
    const coverageOf = (number: string) =>
      Object.fromEntries(
        rows.filter((row) => row.number === number).map((row) => [row.item.code, row.coverage]),
      );
    expect(coverageOf('MR-00001')).toEqual({ 'FAB-WOV-01': 'can_allocate', 'BTN-SHELL-01': 'can_allocate' });
    // Thread shows "waiting_on_inspection" instead once its expected receipt is in quarantine.
    expect(coverageOf('MR-00002')).toEqual({ 'ZIP-NYL-01': 'short', 'THR-POLY-01': 'short' });
  });

  it('MRI-T20 TC2: the store in-charge allocates MR-00001 and the storekeeper issues it, which closes the request', async () => {
    const shift = await startShift();
    const { branch, seeded, inChargeToken, storekeeperToken } = shift;
    const request = await readRequest(shift, 'MR-00001');
    const lineIds = request.lines.map((line) => line.lineId);

    const proposal = await call({
      method: 'GET',
      path: `/v1/inventory/allocations/proposal?requestLineIds=${lineIds.join(',')}`,
      bearer: inChargeToken,
      branch,
    });
    expect(proposal.status).toBe(200);
    const proposed = (proposal.body.payload as { lines: { short: { value: string } }[] }).lines;
    expect(proposed.map((line) => compareDecimal(line.short.value, '0'))).toEqual([0, 0]);

    const allocated = await call({
      method: 'POST',
      path: '/v1/inventory/allocations',
      bearer: inChargeToken,
      branch,
      body: { commandId: uuidv7(), businessDate: seeded.businessDate, requestLineIds: lineIds },
    });
    expect(allocated.status).toBe(200);
    const taken = (
      allocated.body.payload as {
        lines: { requestLineId: string; taken: { reservationId: string }[] }[];
      }
    ).lines;
    const reservationOf = (lineId: string): string => {
      const reservationId = taken.find((line) => line.requestLineId === lineId)?.taken[0]?.reservationId;
      if (!reservationId) {
        throw new Error(`Request line ${lineId} was not allocated.`);
      }
      return reservationId;
    };

    const held = stockAt(await readStock(shift, inChargeToken), {
      itemCode: 'FAB-WOV-01',
      locationCode: 'STO-A1',
    });
    expect(compareDecimal(held.reserved?.value ?? '0', '80')).toBe(0);

    const issued = await call({
      method: 'POST',
      path: '/v1/inventory/material-requests/issue',
      bearer: storekeeperToken,
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        materialRequestId: request.materialRequestId,
        lines: request.lines.map((line) => ({
          reservationId: reservationOf(line.lineId),
          quantity: line.requested,
        })),
      },
    });
    expect(issued.status).toBe(200);
    expect((issued.body.payload as { requestState: string }).requestState).toBe('closed');

    const ledger = await call({
      method: 'GET',
      path: `/v1/inventory/ledger?itemId=${seeded.itemIds['FAB-WOV-01']}`,
      bearer: storekeeperToken,
      branch,
    });
    const issues = (ledger.body.payload as { rows: LedgerEntry[] }).rows.filter(
      (entry) => entry.movementType === 'issue_production',
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ to: { code: 'PRD-01' }, sourceDocument: { code: 'MR-00001' } });

    const afterIssue = await readStock(shift, storekeeperToken);
    const onFloor = stockAt(afterIssue, { itemCode: 'FAB-WOV-01', locationCode: 'PRD-01' });
    expect(compareDecimal(onFloor.onHand.value, '80')).toBe(0);
    const inStore = stockAt(afterIssue, { itemCode: 'FAB-WOV-01', locationCode: 'STO-A1' });
    expect(compareDecimal(inStore.onHand.value, '40')).toBe(0);
    expect((await readRequest(shift, 'MR-00001')).state).toBe('closed');
  });

  it('RCV-T19 TC2 the seeded buyer issues a gate pass for a submitted expected receipt and gets GP-00001', async () => {
    const { seeded, branch } = await startShift();
    const buyer = await makeUser('BUYER-2', demoRoleKeys('buyer'), branch);

    const issued = await call({
      method: 'POST',
      path: '/v1/purchasing/gate-passes',
      bearer: await buyer.token(),
      branch,
      body: {
        commandId: uuidv7(),
        businessDate: seeded.businessDate,
        expectedReceiptId: seeded.expectedReceiptIds[0],
        vehicleRef: 'DHAKA-METRO-11-6677',
        driverName: 'Demo driver',
        sealRef: null,
      },
    });

    expect(issued.status).toBe(200);
    expect(issued.body.payload).toMatchObject({ number: 'GP-00001' });
  });

  it('#296 TC2: the sample purchase-order file previews with every row ready and no refused row', async () => {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: scope,
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const buyer = await makeUser('BUYER-1', demoRoleKeys('buyer'), seeded.branchId);
    const form = new FormData();
    form.append(
      'file',
      new Blob([readFileSync(join(__dirname, '../demo/sample-purchase-orders.csv'))]),
      'sample-purchase-orders.csv',
    );
    form.append(
      'payload',
      JSON.stringify({
        sourceSystemKey: 'demo_file',
        fileFormat: 'csv',
        decimalSeparator: '.',
        dateFormat: 'YYYY-MM-DD',
      }),
    );

    const response = await fetch(`${baseUrl}/v1/purchasing/purchase-orders/import/preview`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await buyer.token()}`,
        [BRANCH_HEADER]: seeded.branchId,
      },
      body: form,
    });
    const reply = (await response.json()) as Record<
      string,
      { refusedCount: number; readyCount: number; newOrderCount: number }
    >;
    const preview = reply['data'];

    expect(response.status).toBe(200);
    expect(preview?.refusedCount).toBe(0);
    expect(preview?.readyCount).toBe(5);
    expect(preview?.newOrderCount).toBe(3);
  });
});
