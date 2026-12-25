import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { permissionKey } from '@loomtiq/auth';
import { BRANCH_HEADER, placeRuleErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import { orgScopeResolver } from '@loomtiq/org';
import { seedDemo } from '../demo/seed';
import { registeredPermissions } from '../permissions';
import { hostUsers, startHostApi } from './host-support';

const database = useTestDatabase();
const FABRIC_CODE = 'FAB-WOV-01';
const OPENING_BALANCE_PATH = '/v1/inventory/movements/opening-balance';
const PUT_AWAY_PATH = '/v1/inventory/movements/put-away';
const UNPROCESSABLE = 422;

interface Reply {
  status: number;
  body: { code?: string; [field: string]: unknown };
}

interface StockRow {
  stockKeyId: string;
  status: string;
  item: { code: string };
  location: { code: string };
}

describe('#932 the running API refuses stock into a zone that does not take it', () => {
  let issuer: TestIssuer;
  let app: INestApplication | undefined;
  let baseUrl: string;
  const { makeOwner } = hostUsers(database, () => issuer);

  beforeAll(async () => {
    issuer = await createTestIssuer();
  });

  beforeEach(async () => {
    await database.reset();
    const started = await startHostApi(database, issuer, orgScopeResolver(database.app));
    app = started.app;
    baseUrl = started.baseUrl;
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function demoShift() {
    const owner = await makeOwner();
    const seeded = await seedDemo({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    const bearer = await issuer.issueAccessToken({
      id: owner.id,
      tenantId: owner.tenantId,
      loginId: 'DEMO-OWN',
    });
    return { seeded, bearer, branchId: seeded.branchId };
  }

  type Shift = Awaited<ReturnType<typeof demoShift>>;

  async function send(
    shift: Shift,
    request: { method: 'GET' | 'POST'; path: string; body?: unknown },
  ): Promise<Reply> {
    const response = await fetch(`${baseUrl}${request.path}`, {
      method: request.method,
      headers: {
        authorization: `Bearer ${shift.bearer}`,
        [BRANCH_HEADER]: shift.branchId,
        ...(request.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
    });
    return { status: response.status, body: (await response.json()) as Reply['body'] };
  }

  /** A setup step must succeed; a refusal names the request and the server's answer. */
  async function step(shift: Shift, request: Parameters<typeof send>[1]): Promise<Reply> {
    const reply = await send(shift, request);
    if (reply.status >= 400) {
      throw new Error(
        `${request.method} ${request.path} answered ${reply.status}: ${JSON.stringify(reply.body)}`,
      );
    }
    return reply;
  }

  function idOf(ids: Readonly<Record<string, string>>, code: string): string {
    const id = ids[code];
    if (!id) {
      throw new Error(`#932 needs the demo ${code}`);
    }
    return id;
  }

  /** Opens 10 metres of fabric at a demo place in the given status and returns its stock key. */
  async function openFabricAt(
    shift: Shift,
    place: { code: string; status: 'available' | 'quality_hold' },
  ): Promise<string> {
    await step(shift, {
      method: 'POST',
      path: OPENING_BALANCE_PATH,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        lines: [
          {
            itemId: idOf(shift.seeded.itemIds, FABRIC_CODE),
            variantId: null,
            quantity: { value: '10', unit: 'MTR' },
            toLocationId: idOf(shift.seeded.locationIds, place.code),
            status: place.status,
            lot: { code: 'WOV-LOT-1' },
          },
        ],
      },
    });
    const stock = await step(shift, { method: 'GET', path: '/v1/inventory/stock' });
    const rows = (stock.body['data'] as { rows: StockRow[] }).rows;
    const row = rows.find(
      (candidate) =>
        candidate.item.code === FABRIC_CODE &&
        candidate.location.code === place.code &&
        candidate.status === place.status,
    );
    if (!row) {
      throw new Error(`#932 found no ${place.status} fabric at ${place.code}`);
    }
    return row.stockKeyId;
  }

  function putAwayToStore(shift: Shift, stockKeyId: string): Promise<Reply> {
    return send(shift, {
      method: 'POST',
      path: PUT_AWAY_PATH,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        lines: [
          {
            stockKeyId,
            quantity: { value: '10', unit: 'MTR' },
            toLocationId: idOf(shift.seeded.locationIds, 'STO-A1'),
          },
        ],
      },
    });
  }

  it('#932 TC1 a held unit put away into the general bin is refused with place_zone_mismatch', async () => {
    const shift = await demoShift();
    const held = await openFabricAt(shift, { code: 'QUA-01', status: 'quality_hold' });

    const reply = await putAwayToStore(shift, held);

    expect(reply.status).toBe(UNPROCESSABLE);
    expect(reply.body.code).toBe(placeRuleErrors.zoneMismatch.code);
  });

  it('#932 TC2 an available unit is put away into the general bin', async () => {
    const shift = await demoShift();
    const available = await openFabricAt(shift, { code: 'QUA-01', status: 'available' });

    const reply = await putAwayToStore(shift, available);

    expect(reply.status).toBe(200);
  });
});
