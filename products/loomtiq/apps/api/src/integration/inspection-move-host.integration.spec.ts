import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { permissionKey } from '@loomtiq/auth';
import { BRANCH_HEADER } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { orgScopeResolver } from '@loomtiq/org';
import { seedDemo } from '../demo/seed';
import { demoRoles } from '../demo/seed-data';
import { registeredPermissions } from '../permissions';
import { hostUsers, receiptLinesFor, startHostApi } from './host-support';

const database = useTestDatabase();
const FABRIC_CODE = 'FAB-WOV-01';

interface WorklistRow {
  requestId: string;
  number: string;
  version: number;
  state: string;
  item: { code: string };
  place?: { code: string } | null;
}

interface StockRow {
  item: { code: string };
  location: { code: string };
  status: string;
  onHand: { value: string };
}

interface LedgerEntry {
  movementType: string;
  from: { code: string };
  to: { code: string };
  sourceDocument: { type: string; code: string } | null;
}

describe('INS-T09 inspection move through the host', () => {
  let app: INestApplication;
  let baseUrl: string;
  let issuer: TestIssuer;
  const { makeOwner, makeUser } = hostUsers(database, () => issuer);

  /** A setup or action step must succeed; a refusal names the request and the server's answer. */
  async function step<T>(
    shift: { branchId: string },
    request: { method: 'GET' | 'POST'; path: string; bearer: string; body?: unknown },
  ): Promise<T> {
    const response = await fetch(`${baseUrl}${request.path}`, {
      method: request.method,
      headers: {
        authorization: `Bearer ${request.bearer}`,
        [BRANCH_HEADER]: shift.branchId,
        ...(request.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
    });
    const parsed = (await response.json()) as { ['data']?: T };
    if (response.status >= 400 || parsed['data'] === undefined) {
      throw new Error(
        `${request.method} ${request.path} answered ${response.status}: ${JSON.stringify(parsed)}`,
      );
    }
    return parsed['data'];
  }

  function keysOf(roleCode: string): readonly string[] {
    const role = demoRoles.find((candidate) => candidate.code === roleCode);
    if (!role) {
      throw new Error(`The demo has no role "${roleCode}".`);
    }
    return role.permissionKeys;
  }

  async function tokenOf(code: string, roleCode: string, branchId: string): Promise<string> {
    return (await makeUser(code, keysOf(roleCode), branchId)).token();
  }

  async function startShift() {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    return {
      seeded,
      branchId: seeded.branchId,
      clerk: await tokenOf('CLERK-1', 'receiving-clerk', seeded.branchId),
      inspector: await tokenOf('INSP-1', 'quality-inspector', seeded.branchId),
      storekeeper: await tokenOf('STORE-1', 'storekeeper', seeded.branchId),
    };
  }

  type Shift = Awaited<ReturnType<typeof startShift>>;

  function locationIdOf(shift: Shift, code: string): string {
    const locationId = shift.seeded.locationIds[code];
    if (!locationId) {
      throw new Error(`Location ${code} is missing.`);
    }
    return locationId;
  }

  /** The clerk confirms the first expected receipt: the fabric to QUA-01, the rest to RCV-01. */
  async function receiveFabricIntoQuarantine(shift: Shift): Promise<void> {
    const expectedReceiptId = shift.seeded.expectedReceiptIds[0];
    if (!expectedReceiptId) {
      throw new Error('INS-T09 needs a seeded expected receipt');
    }
    const detail = await step<{
      supplier: { id: string };
      lines: {
        purchaseOrderLineId: string;
        item: { code: string };
        quantity: { value: string; unit: string };
      }[];
    }>(shift, {
      method: 'GET',
      path: `/v1/purchasing/expected-receipts/${expectedReceiptId}`,
      bearer: shift.clerk,
    });
    const draft = await step<{ goodsReceiptId: string; version: number }>(shift, {
      method: 'POST',
      path: '/v1/purchasing/goods-receipts',
      bearer: shift.clerk,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        supplierId: detail.supplier.id,
        expectedReceiptId,
        deliveryNoteRef: 'DN-INS-0001',
        vehicleRef: null,
        goodsReceiptId: null,
        expectedVersion: null,
        lines: receiptLinesFor(detail.lines, FABRIC_CODE, (code) => locationIdOf(shift, code)),
      },
    });
    await step(shift, {
      method: 'POST',
      path: `/v1/purchasing/goods-receipts/${draft.goodsReceiptId}/confirm`,
      bearer: shift.clerk,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        goodsReceiptId: draft.goodsReceiptId,
        expectedVersion: draft.version,
      },
    });
  }

  async function fabricRequest(shift: Shift): Promise<WorklistRow> {
    const worklist = await step<{ rows: WorklistRow[] }>(shift, {
      method: 'GET',
      path: '/v1/quality/worklist',
      bearer: shift.storekeeper,
    });
    const row = worklist.rows.find((candidate) => candidate.item.code === FABRIC_CODE);
    if (!row) {
      throw new Error('INS-T09 expected an inspection request for the fabric');
    }
    return row;
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
    ({ app, baseUrl } = await startHostApi(database, issuer, orgScopeResolver(database.app)));
  });

  beforeEach(async () => {
    await database.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('INS-T09 TC2 the storekeeper moves a held lot to the inspection area, the ledger names the request, and the released lot waits there for put-away', async () => {
    const shift = await startShift();
    await receiveFabricIntoQuarantine(shift);
    const held = await fabricRequest(shift);
    expect(held.place).toMatchObject({ code: 'QUA-01' });

    const moved = await step<{ version: number; state: string; movementId: string }>(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${held.requestId}/move-to-inspection`,
      bearer: shift.storekeeper,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        requestId: held.requestId,
        expectedRequestVersion: held.version,
        toLocationId: locationIdOf(shift, 'INS-01'),
      },
    });

    const ledger = await step<{ rows: LedgerEntry[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/ledger?itemId=' + (await fabricItemId(shift)),
      bearer: shift.storekeeper,
    });
    const transfer = ledger.rows.find((entry) => entry.movementType === 'transfer');
    expect(transfer).toMatchObject({
      from: { code: 'QUA-01' },
      to: { code: 'INS-01' },
      sourceDocument: { type: 'inspection_request', code: held.number },
    });
    expect((await fabricRequest(shift)).place).toMatchObject({ code: 'INS-01' });

    await step(shift, {
      method: 'POST',
      path: `/v1/quality/requests/${held.requestId}/disposition`,
      bearer: shift.inspector,
      body: {
        commandId: uuidv7(),
        requestId: held.requestId,
        expectedRequestVersion: moved.version,
        action: 'release',
        reason: null,
      },
    });

    const putAway = await step<{ rows: StockRow[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/stock?locationType=quality&status=available',
      bearer: shift.storekeeper,
    });
    expect(
      putAway.rows.filter((row) => row.item.code === FABRIC_CODE && row.location.code === 'INS-01'),
    ).toMatchObject([{ status: 'available', onHand: { value: '100' } }]);
  });

  async function fabricItemId(shift: Shift): Promise<string> {
    const stock = await step<{ rows: { item: { id: string; code: string } }[] }>(shift, {
      method: 'GET',
      path: '/v1/inventory/stock',
      bearer: shift.storekeeper,
    });
    const row = stock.rows.find((candidate) => candidate.item.code === FABRIC_CODE);
    if (!row) {
      throw new Error('INS-T09 expected fabric stock');
    }
    return row.item.id;
  }
});
