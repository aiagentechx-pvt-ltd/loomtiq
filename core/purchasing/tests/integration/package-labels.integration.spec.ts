import { InMemoryObjectStorage } from '@loomtiq/files';
import { PermissionCatalogue } from '@loomtiq/auth';
import { packageLabelsSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { PurchasingController } from '../../api/purchasing.controller';
import type { PurchasingRequest } from '../../api/request';
import { readDeclaredPackageSubjects } from '../../application/read-declared-package-subjects';
import { readPackageLabels } from '../../application/read-package-labels';
import { permissions, saveExpectedReceiptCommand } from '../../index';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import { placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const packageOf = (input: {
  label: string;
  value: string;
  unit: string;
  lotCode: string | null;
}) => ({
  label: input.label,
  typeKey: 'box',
  quantity: { value: input.value, unit: input.unit },
  lotCode: input.lotCode,
  netWeight: null,
  grossWeight: null,
  attributes: [],
});

async function orderLinePair(): Promise<[string, string]> {
  const lineIds = await placeOrder(directory, parties);
  const first = lineIds[0];
  const second = lineIds[1];
  if (!first || !second) {
    throw new Error('the order needs both lines');
  }
  return [first, second];
}

async function saveReceipt(
  lineUnits: { lineId: string; units: object[]; quantity: { value: string; unit: string } }[],
) {
  const at = home();
  const saved = await executeCommand(
    await callerWith(at.user),
    saveExpectedReceiptCommand(optionsFor(at, directory)),
    {
      commandId: uuidv7(),
      supplierId: parties.supplierId,
      expectedArrivalDate: '2026-12-05',
      expectedReceiptId: null,
      expectedVersion: null,
      supplierDocumentRef: null,
      vehicleRef: null,
      replaces: null,
      source: null,
      lines: lineUnits.map(({ lineId, units, quantity }) => ({
        purchaseOrderLineId: lineId,
        quantity,
        supplierLotCode: null,
        units,
      })),
    },
  );
  return saved.data.expectedReceiptId;
}

function requestOf(user: SeededUser, branchId: string | null): PurchasingRequest {
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: branchId,
    },
  };
}

const controller = () =>
  new PurchasingController({
    db: database.app,
    catalogue,
    resolver: database.resolver,
    ports: optionsFor(home(), directory).ports,
    storage: new InMemoryObjectStorage(),
  });

describe('package labels of an expected receipt', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#71 TC1 numbers three packages across two lines 1 of 3 to 3 of 3 with code, label, lot, item and quantity', async () => {
    const [firstLine, secondLine] = await orderLinePair();
    const id = await saveReceipt([
      {
        lineId: firstLine,
        quantity: { value: '10', unit: 'EA' },
        units: [
          packageOf({ label: 'R-1', value: '4', unit: 'EA', lotCode: 'LOT-A' }),
          packageOf({ label: 'R-2', value: '6', unit: 'EA', lotCode: null }),
        ],
      },
      {
        lineId: secondLine,
        quantity: { value: '5', unit: 'KG' },
        units: [packageOf({ label: 'R-3', value: '5', unit: 'KG', lotCode: 'LOT-B' })],
      },
    ]);
    const labels = await readPackageLabels(readerFor(home().user, directory), id);
    expect(packageLabelsSchema.safeParse(labels).success).toBe(true);
    expect(labels.supplier).toMatchObject({ id: parties.supplierId, code: 'SUP-1' });
    expect(labels.labels).toEqual([
      {
        id: expect.any(String),
        packageCode: 'PKG-000001',
        label: 'R-1',
        number: 1,
        total: 3,
        lotCode: 'LOT-A',
        item: { id: parties.itemId, code: 'ITEM-1', name: 'ITEM-1' },
        quantity: { value: '4', unit: 'EA' },
      },
      {
        id: expect.any(String),
        packageCode: 'PKG-000002',
        label: 'R-2',
        number: 2,
        total: 3,
        lotCode: null,
        item: { id: parties.itemId, code: 'ITEM-1', name: 'ITEM-1' },
        quantity: { value: '6', unit: 'EA' },
      },
      {
        id: expect.any(String),
        packageCode: 'PKG-000003',
        label: 'R-3',
        number: 3,
        total: 3,
        lotCode: 'LOT-B',
        item: { id: parties.itemId, code: 'ITEM-1', name: 'ITEM-1' },
        quantity: { value: '5', unit: 'KG' },
      },
    ]);
  });

  it('#71 TC2 does not find the receipt of another tenant or branch', async () => {
    const [firstLine] = await orderLinePair();
    const id = await saveReceipt([
      {
        lineId: firstLine,
        quantity: { value: '10', unit: 'EA' },
        units: [packageOf({ label: 'R-1', value: '10', unit: 'EA', lotCode: null })],
      },
    ]);
    const otherBranch = home().tenant.users.branch[1];
    if (!otherBranch) {
      throw new Error('the fixture needs a second branch user');
    }
    await expect(readPackageLabels(readerFor(otherBranch, directory), id)).rejects.toMatchObject({
      code: 'WRITE-002',
      status: 404,
    });
    const otherTenant = database.fixture.tenants[1];
    const otherTenantBranch = otherTenant?.branches[0];
    if (!otherTenant || !otherTenantBranch) {
      throw new Error('the fixture needs a second tenant with a branch');
    }
    await expect(
      controller().packageLabels(requestOf(otherTenant.users.corporate, otherTenantBranch.id), id),
    ).rejects.toMatchObject({ code: 'WRITE-002', status: 404 });
  });

  it('#71 TC4 returns an empty list when the receipt has no declared packages', async () => {
    const [firstLine, secondLine] = await orderLinePair();
    const id = await saveReceipt([
      { lineId: firstLine, quantity: { value: '10', unit: 'EA' }, units: [] },
      { lineId: secondLine, quantity: { value: '5', unit: 'KG' }, units: [] },
    ]);
    const labels = await readPackageLabels(readerFor(home().user, directory), id);
    expect(packageLabelsSchema.safeParse(labels).success).toBe(true);
    expect(labels.labels).toEqual([]);
  });
});

const ports = () => optionsFor(home(), directory).ports;

describe('declared package subjects by id', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  async function savedPackages() {
    const [line] = await orderLinePair();
    const id = await saveReceipt([
      {
        lineId: line,
        quantity: { value: '9', unit: 'EA' },
        units: [
          packageOf({ label: 'S-1', value: '4', unit: 'EA', lotCode: 'LOT-A' }),
          packageOf({ label: 'S-2', value: '5', unit: 'EA', lotCode: null }),
        ],
      },
    ]);
    return (await readPackageLabels(readerFor(home().user, directory), id)).labels;
  }

  it('#920 gives each package its code, branch, lot, quantity and item name from one read', async () => {
    const labels = await savedPackages();
    const subjects = await readAs(home().user, (tx) =>
      readDeclaredPackageSubjects(
        tx,
        labels.map((label) => label.id),
        ports(),
      ),
    );
    expect(subjects).toHaveLength(2);
    expect(subjects.find((subject) => subject.packageCode === 'PKG-000001')).toEqual({
      id: labels[0]?.id,
      branchId: home().branch.id,
      packageCode: 'PKG-000001',
      typeKey: 'box',
      label: 'S-1',
      lotCode: 'LOT-A',
      quantity: { value: '4', unit: 'EA' },
      itemName: 'ITEM-1',
    });
    expect(subjects.find((subject) => subject.packageCode === 'PKG-000002')).toMatchObject({
      lotCode: null,
      quantity: { value: '5', unit: 'EA' },
    });
  });

  it('#920 leaves out an unknown id and a package of another branch', async () => {
    const labels = await savedPackages();
    const otherBranch = home().tenant.users.branch[1];
    if (!otherBranch) {
      throw new Error('the fixture needs a second branch user');
    }
    const ids = [...labels.map((label) => label.id), uuidv7()];
    const asHome = await readAs(home().user, (tx) => readDeclaredPackageSubjects(tx, ids, ports()));
    expect(asHome).toHaveLength(2);
    const asOther = await readAs(otherBranch, (tx) =>
      readDeclaredPackageSubjects(tx, ids, ports()),
    );
    expect(asOther).toEqual([]);
  });

  it('#920 answers an empty list for no ids', async () => {
    const none = await readAs(home().user, (tx) => readDeclaredPackageSubjects(tx, [], ports()));
    expect(none).toEqual([]);
  });
});
