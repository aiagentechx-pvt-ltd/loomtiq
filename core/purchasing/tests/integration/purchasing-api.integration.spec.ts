import { InMemoryObjectStorage } from '@loomtiq/files';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { PurchasingController } from '../../api/purchasing.controller';
import type { PurchasingRequest } from '../../api/request';
import { encodeCursor } from '../../application/read-support';
import { permissions } from '../../index';
import { fakePackageTypes } from '../fake-package-ports';
import {
  ALL_KEYS,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
} from './command-fixture';
import { FakeInventory } from './fake-inventory';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

function controllerWith(inventory: FakeInventory): PurchasingController {
  const at = home();
  return new PurchasingController({
    db: database.app,
    catalogue,
    resolver: database.resolver,
    ports: optionsFor(at, directory, { inventory }).ports,
    storage: new InMemoryObjectStorage(),
    businessDateOf: () => Promise.resolve(HOST_BUSINESS_DATE),
  });
}

function requestAt(branchId: string | null): PurchasingRequest {
  const { user } = home();
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: branchId,
    },
  };
}

describe('purchasing routes through the controller', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('PUR-T05 TC7 saves a draft and confirms it at the active branch', async () => {
    const controller = controllerWith(new FakeInventory());
    const request = requestAt(home().branch.id);
    const lineIds = await placeOrder(directory, parties);
    const saved = await controller.saveDraft(request, draftBody(parties, lineIds));
    const id = saved.data.goodsReceiptId;
    const confirmed = await controller.confirm(request, id, {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      goodsReceiptId: id,
      expectedVersion: 1,
    });
    expect(confirmed.data).toMatchObject({ status: 'confirmed', goodsReceiptId: id });
    const detail = await controller.goodsReceipt(request, id);
    expect(detail.data).toMatchObject({ number: 'GRN-00001', status: 'confirmed' });
  });

  it('PUR-T05 TC7 refuses a body id that differs from the address', async () => {
    const controller = controllerWith(new FakeInventory());
    const request = requestAt(home().branch.id);
    const body = {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      goodsReceiptId: uuidv7(),
      expectedVersion: 1,
    };
    await expect(controller.confirm(request, uuidv7(), body)).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    await expect(controller.discard(request, uuidv7(), body)).rejects.toMatchObject({
      code: 'WRITE-001',
    });
  });

  it('#110 TC1 the package-types read returns the types of the port', () => {
    const controller = controllerWith(new FakeInventory());
    expect(controller.packageTypes().data).toEqual({ rows: fakePackageTypes });
  });

  it('#37 TC2 with no pack types the package-types list is empty, never invented', () => {
    const at = home();
    const controller = new PurchasingController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: {
        ...optionsFor(at, directory, { inventory: new FakeInventory() }).ports,
        packageTypes: () => [],
      },
      storage: new InMemoryObjectStorage(),
      businessDateOf: () => Promise.resolve(HOST_BUSINESS_DATE),
    });
    expect(controller.packageTypes().data).toEqual({ rows: [] });
  });

  it('PUR-T05 TC7 refuses a command when no branch is active', async () => {
    const controller = controllerWith(new FakeInventory());
    const lineIds = await placeOrder(directory, parties);
    await expect(
      controller.saveDraft(requestAt(null), draftBody(parties, lineIds)),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
  });

  it('#709 TC5 a bad page token on the purchase-orders list is refused with WRITE-001', async () => {
    const controller = controllerWith(new FakeInventory());
    const token = encodeCursor('-'.repeat(36));
    await expect(
      controller.purchaseOrders(requestAt(home().branch.id), { pageToken: token }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'pageToken' }] });
  });
});
