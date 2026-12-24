import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { z } from 'zod';
import { permissionKey } from '@loomtiq/auth';
import {
  BRANCH_HEADER,
  purchasingCommandErrors,
  supplierPortalHomeSchema,
  supplierPortalPaths,
  workingContextSchema,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import type { ScopeResolver } from '@loomtiq/tenancy';
import { buildModulePorts } from '../modules/ports';
import { seedDemo } from '../demo/seed';
import { demoBranch, demoRoles } from '../demo/seed-data';
import { registeredPermissions } from '../permissions';
import { connectBranch } from './connected-branch';
import { hostUsers, startHostApi } from './host-support';
import { insertSupplierUser } from './supplier-user.sql-escape';

const database = useTestDatabase();

interface Reply {
  status: number;
  payload: unknown;
}

const previewSchema = z.object({
  commandId: z.string(),
  readyCount: z.number(),
  refusedCount: z.number(),
  rows: z.array(z.object({ issues: z.array(z.object({ code: z.string() })) })),
});
const committedSchema = z.object({ expectedReceiptId: z.string() });
const boardSchema = z.object({
  rows: z.array(z.object({ expectedReceiptId: z.string().nullable() })),
});

/** The demo supplier with an open order, which the invite page's supplier list needs. */
const SUPPLIER_WITH_OPEN_ORDER = 'SUP-BG-02';
/** The demo supplier with expected receipts of its own, and no open order. */
const SUPPLIER_WITH_OWN_RECEIPTS = 'SUP-BG-01';
/** Seeding the demo through the real commands takes longer than the default 60 s. */
const SEED_TIMEOUT_MS = 120_000;
const ITEM_CODE = 'FAB-WOV-01';
const ITEM_UNIT = 'MTR';

const packingListMapping = {
  fields: {
    supplierDocumentNumber: 'Document',
    purchaseOrderNumber: 'Order',
    itemCode: 'Item',
    packageNumber: 'Package',
    packageType: 'Type',
    quantity: 'Quantity',
    unit: 'Unit',
  },
  attributes: {},
};

describe('SUP-H01 supplier portal end to end', () => {
  let app: INestApplication;
  let baseUrl: string;
  let issuer: TestIssuer;
  let scope: ScopeResolver;
  const { makeOwner, makeUser } = hostUsers(database, () => issuer);

  let branch: string;
  let businessDate: string;
  let demoOwner: { id: string; tenantId: string };
  let asOpenOrder: { bearer: string; branch: string };
  let asOwnReceipts: { bearer: string; branch: string };
  let asBuyer: { bearer: string; branch: string };
  let openOrderSupplierId: string;
  let itemId: string;
  let companyId: string;
  // Set by the steps that make them; later steps read them, so the cases keep their order.
  let orderNumber = '';
  let expectedReceiptId = '';

  /** A supplier user as the invitation makes it, signed in through the test issuer. */
  async function makeSupplierUser(input: {
    tenantId: string;
    supplierId: string;
    supplierCode: string;
  }): Promise<string> {
    const loginId = `${input.supplierCode}.dispatch`;
    const id = await insertSupplierUser({
      adminUrl: database.adminUrl,
      tenantId: input.tenantId,
      loginId,
      partyId: input.supplierId,
      branchId: branch,
      roleCode: 'supplier-dispatch',
    });
    return issuer.issueAccessToken({ id, tenantId: input.tenantId, loginId });
  }

  async function send(
    path: string,
    init: { method?: string; bearer: string; branch: string; body?: unknown },
  ): Promise<Reply> {
    const isJson = init.body !== undefined && !(init.body instanceof FormData);
    const response = await fetch(`${baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${init.bearer}`,
        [BRANCH_HEADER]: init.branch,
        ...(isJson ? { 'content-type': 'application/json' } : {}),
      },
      ...(init.body === undefined
        ? {}
        : { body: init.body instanceof FormData ? init.body : JSON.stringify(init.body) }),
    });
    const text = await response.text();
    const parsed: unknown = text ? JSON.parse(text) : {};
    const payload =
      typeof parsed === 'object' && parsed !== null && 'data' in parsed
        ? Reflect.get(parsed, 'data')
        : parsed;
    return { status: response.status, payload };
  }

  /** A multipart request as the web client sends it: the file part and a JSON payload part. */
  function uploadOf(csv: string, payload: unknown): FormData {
    const form = new FormData();
    form.append('file', new Blob([csv]), 'packing-list.csv');
    form.append('payload', JSON.stringify(payload));
    return form;
  }

  /** A packing list with one package of the open order. */
  function packingListCsv(documentNumber: string, quantity = '10'): string {
    const packageType = buildModulePorts({ db: database.app, resolver: scope })
      .purchasing.packageTypes()
      .find((type) => type.attributes.every((attribute) => !attribute.required));
    return [
      'Document,Order,Item,Package,Type,Quantity,Unit',
      `${documentNumber},${orderNumber},${ITEM_CODE},PKG-0001,${packageType?.typeKey},${quantity},${ITEM_UNIT}`,
    ].join('\n');
  }

  function packingListPayload() {
    return {
      expectedArrivalDate: businessDate,
      vehicleRef: null,
      fileFormat: 'csv',
      decimalSeparator: '.',
      dateFormat: 'YYYY-MM-DD',
      mapping: packingListMapping,
    };
  }

  function sheetPath(): string {
    return supplierPortalPaths.gatePassSheet.replace('{expectedReceiptId}', expectedReceiptId);
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
    scope = orgScopeResolver(database.app);
    const host = await startHostApi(database, issuer, scope);
    app = host.app;
    baseUrl = host.baseUrl;

    // The seed refuses a tenant that already has items, so the database starts empty.
    await database.reset();
    const owner = await makeOwner();
    demoOwner = owner;
    const seeded = await seedDemo({
      db: database.app,
      resolver: scope,
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
    });
    branch = seeded.branchId;
    businessDate = seeded.businessDate;
    const supplierId = (code: string): string => {
      const id = seeded.supplierIds[code];
      if (!id) {
        throw new Error(`The demo has no supplier ${code}.`);
      }
      return id;
    };
    const seededItemId = seeded.itemIds[ITEM_CODE];
    if (!seededItemId) {
      throw new Error(`The demo has no item ${ITEM_CODE}.`);
    }
    itemId = seededItemId;
    companyId = seeded.companyId;
    openOrderSupplierId = supplierId(SUPPLIER_WITH_OPEN_ORDER);
    asOpenOrder = {
      bearer: await makeSupplierUser({
        tenantId: owner.tenantId,
        supplierId: openOrderSupplierId,
        supplierCode: SUPPLIER_WITH_OPEN_ORDER,
      }),
      branch,
    };
    asOwnReceipts = {
      bearer: await makeSupplierUser({
        tenantId: owner.tenantId,
        supplierId: supplierId(SUPPLIER_WITH_OWN_RECEIPTS),
        supplierCode: SUPPLIER_WITH_OWN_RECEIPTS,
      }),
      branch,
    };
    const buyerRole = demoRoles.find((role) => role.code === 'buyer');
    const buyer = await makeUser('BUYER-1', buyerRole?.permissionKeys ?? [], branch);
    asBuyer = { bearer: await buyer.token(), branch };
  }, SEED_TIMEOUT_MS);

  afterAll(() => app.close());

  it('#1042 a supplier user reads the time zone of the branch', async () => {
    const context = await send('/auth/context', asOpenOrder);

    expect(context.status).toBe(200);
    expect(workingContextSchema.parse(context.payload).timeZone).toBe(demoBranch.timeZone);
  });

  it("SUP-H01 TC2 the home of the supplier with an open order shows only that supplier's order", async () => {
    const home = await send(supplierPortalPaths.home, asOpenOrder);
    expect(home.status).toBe(200);
    const parsed = supplierPortalHomeSchema.parse(home.payload);
    expect(parsed.orders).toHaveLength(1);
    expect(parsed.shipments).toEqual([]);
    orderNumber = parsed.orders[0]?.purchaseOrder.number ?? '';
    expect(orderNumber).not.toBe('');
  });

  it('SUP-H01 TC2 preview then commit make an expected receipt submitted by the supplier', async () => {
    const csv = packingListCsv('DOC-0001');
    const payload = packingListPayload();
    const preview = await send(supplierPortalPaths.packingListPreview, {
      ...asOpenOrder,
      method: 'POST',
      body: uploadOf(csv, payload),
    });
    expect(preview.status).toBe(200);
    const previewed = previewSchema.parse(preview.payload);
    expect([previewed.readyCount, previewed.refusedCount]).toEqual([1, 0]);
    const committed = await send(supplierPortalPaths.packingListCommit, {
      ...asOpenOrder,
      method: 'POST',
      body: uploadOf(csv, { ...payload, commandId: previewed.commandId }),
    });
    expect(committed.status).toBe(200);
    expectedReceiptId = committedSchema.parse(committed.payload).expectedReceiptId;

    const detail = await send(`/v1/purchasing/expected-receipts/${expectedReceiptId}`, asBuyer);
    expect(detail.payload).toMatchObject({ submittedBy: 'supplier' });
  });

  it('SUP-H01 TC2 the supplier issues the gate pass and the sheet records a supplier as the issuer', async () => {
    const issued = await send(supplierPortalPaths.gatePassIssue, {
      ...asOpenOrder,
      method: 'POST',
      body: {
        commandId: uuidv7(),
        businessDate,
        expectedReceiptId,
        vehicleRef: 'DHAKA-METRO-11-6677',
        driverName: 'Demo driver',
        sealRef: null,
      },
    });
    expect(issued.status).toBe(200);
    const sheet = await send(sheetPath(), asOpenOrder);
    expect(sheet.payload).toMatchObject({ gatePass: { issuedBy: { kind: 'supplier' } } });
  });

  it('SUP-H01 TC2 the inbound board is refused to the supplier with 403', async () => {
    expect((await send('/v1/purchasing/inbound-board', asOpenOrder)).status).toBe(403);
  });

  it("SUP-H01 TC2 a staff buyer sees the supplier's expected receipt on the inbound board", async () => {
    const board = await send('/v1/purchasing/inbound-board', asBuyer);
    expect(board.status).toBe(200);
    const rows = boardSchema.parse(board.payload).rows;
    expect(rows.map((row) => row.expectedReceiptId)).toContain(expectedReceiptId);
  });

  it("SUP-H01 TC2 the other supplier's home shows none of the first supplier's documents", async () => {
    const home = supplierPortalHomeSchema.parse(
      (await send(supplierPortalPaths.home, asOwnReceipts)).payload,
    );
    expect(home.orders.map((order) => order.purchaseOrder.number)).not.toContain(orderNumber);
    expect(home.shipments.map((row) => row.expectedReceipt.id)).not.toContain(expectedReceiptId);
  });

  // The receipt is hidden from the other supplier by row-level security, so both routes answer not found.
  it("SUP-H01 TC2 the other supplier reading the first supplier's gate-pass sheet gets 404", async () => {
    expect((await send(sheetPath(), asOwnReceipts)).status).toBe(404);
  });

  it("SUP-H01 TC2 the other supplier issuing the first supplier's gate pass is refused with 404", async () => {
    const refused = await send(supplierPortalPaths.gatePassIssue, {
      ...asOwnReceipts,
      method: 'POST',
      body: {
        commandId: uuidv7(),
        businessDate,
        expectedReceiptId,
        vehicleRef: 'DHAKA-METRO-11-0001',
        driverName: 'Other driver',
        sealRef: null,
      },
    });
    expect(refused.status).toBe(404);
  });

  it('#1033 TC1 the seeded buyer imports a packing list and its expected receipt is submitted', async () => {
    const csv = packingListCsv('DOC-0002');
    const payload = { ...packingListPayload(), supplierId: openOrderSupplierId, replaces: null };
    const preview = await send('/v1/purchasing/packing-lists/preview', {
      ...asBuyer,
      method: 'POST',
      body: uploadOf(csv, payload),
    });
    expect(preview.status).toBe(200);
    const { commandId } = previewSchema.parse(preview.payload);
    const committed = await send('/v1/purchasing/packing-lists', {
      ...asBuyer,
      method: 'POST',
      body: uploadOf(csv, { ...payload, commandId }),
    });
    expect(committed.status).toBe(200);
    const receiptId = committedSchema.parse(committed.payload).expectedReceiptId;
    const detail = await send(`/v1/purchasing/expected-receipts/${receiptId}`, asBuyer);
    expect(detail.payload).toMatchObject({ status: 'submitted', submittedBy: 'buyer' });
  });

  /** What the supplier's and the buyer's previews of one quantity say about its only row. */
  async function previewedIssues(quantity: string): Promise<string[][]> {
    const csv = packingListCsv('DOC-0003', quantity);
    const payload = packingListPayload();
    const asSupplier = await send(supplierPortalPaths.packingListPreview, {
      ...asOpenOrder,
      method: 'POST',
      body: uploadOf(csv, payload),
    });
    const asStaff = await send('/v1/purchasing/packing-lists/preview', {
      ...asBuyer,
      method: 'POST',
      body: uploadOf(csv, { ...payload, supplierId: openOrderSupplierId, replaces: null }),
    });
    return [asSupplier, asStaff].map((preview) =>
      previewSchema
        .parse(preview.payload)
        .rows.flatMap((row) => row.issues.map((issue) => issue.code)),
    );
  }

  /** What the owner, who may work at every branch, sends. */
  async function sendAsOwner(path: string, branchId: string, body: unknown): Promise<Reply> {
    const { id, tenantId } = demoOwner;
    const bearer = await issuer.issueAccessToken({ id, tenantId, loginId: 'DEMO-OWN' });
    return send(path, { method: 'POST', bearer, branch: branchId, body });
  }

  async function secondBranch(): Promise<string> {
    const { payload } = await sendAsOwner('/v1/master-data/organisation/branches', branch, {
      ...demoBranch,
      code: 'SAVAR-2',
      name: 'Savar store',
      companyId,
    });
    return z.object({ id: z.string() }).parse(payload).id;
  }

  /** The owner saves an order of one line at a branch. */
  function savedOrderAnswer(quantity: string, branchId: string): Promise<Reply> {
    return sendAsOwner('/v1/purchasing/purchase-orders', branchId, {
      commandId: uuidv7(),
      purchaseOrderId: null,
      expectedVersion: null,
      supplierId: openOrderSupplierId,
      orderDate: businessDate,
      note: null,
      lines: [
        {
          lineId: null,
          itemId,
          variantId: null,
          orderedQuantity: { value: quantity, unit: ITEM_UNIT },
          expectedDate: null,
          note: null,
        },
      ],
    });
  }

  // The last case of the file: the branch stays connected from here on.
  it('#1292 TC8 the decimals of the connected system hold for a supplier and for staff, at that branch only', async () => {
    expect(await previewedIssues('1.235')).toEqual([[], []]);

    await connectBranch(
      { db: database.app, resolver: scope },
      {
        tenantId: demoOwner.tenantId,
        userId: demoOwner.id,
        branchId: branch,
        mappedDecimals: { [ITEM_UNIT]: 2 },
      },
    );

    const tooPrecise = [purchasingCommandErrors.tooManyDecimals.code];
    expect(await previewedIssues('1.235')).toEqual([tooPrecise, tooPrecise]);
    expect(await previewedIssues('1.230')).toEqual([[], []]);
    expect(await savedOrderAnswer('1.235', branch)).toMatchObject({
      status: 422,
      payload: { code: purchasingCommandErrors.tooManyDecimals.code },
    });
    expect((await savedOrderAnswer('1.235', await secondBranch())).status).toBe(200);
  });
});
