import { randomUUID } from 'node:crypto';
import { InMemoryObjectStorage } from '@loomtiq/files';
import { PermissionCatalogue } from '@loomtiq/auth';
import {
  gatePassCode,
  gatePassErrors,
  packageWeightErrors,
  receivedUnitErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { asUser } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { PurchasingController } from '../../api/purchasing.controller';
import { ReceivingDepthController } from '../../api/receiving-depth.controller';
import type { PurchasingDeps } from '../../api/deps';
import type { PurchasingRequest } from '../../api/request';
import { httpWriteFailure } from '../../api/write-error.filter';
import { permissions, type PackageWeightRules, type WordedReason } from '../../index';
import {
  ALL_KEYS,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  readAs,
  UnitList,
} from './command-fixture';
import { FakeInventory } from './fake-inventory';
import { declaredPackageIds, submitWithPackages } from './package-weight-fixture';
import { insertExpectedReceipt } from './purchasing-fixtures';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const [supplierId, itemId, locationId] = ['SUP-1', 'ITEM-1', 'RECV-1'].map((code) =>
  directory.add(code),
);
const parties: Parties = {
  supplierId: supplierId ?? '',
  itemId: itemId ?? '',
  locationId: locationId ?? '',
};
const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const rules: PackageWeightRules = {
  grossWeightTolerance: { overPercent: '2', underPercent: '2' },
  reasons: [{ code: 'moisture', label: 'Moisture' }],
};

const restReasons: readonly WordedReason[] = [
  { code: 'supplier_will_not_deliver', label: 'The supplier will not deliver the rest' },
  { code: 'buyer_cancelled', label: 'The buyer cancelled the rest' },
  { code: 'delivered_elsewhere', label: 'Delivered another way' },
];

function controllers(wired: { restClosureReasons?: () => readonly WordedReason[] } = {}) {
  const at = home();
  const units = new UnitList();
  units.add('GRM', 6);
  const options = optionsFor(at, directory, { inventory: new FakeInventory(), units });
  const deps: PurchasingDeps = {
    ...hostDeps(),
    ports: {
      ...options.ports,
      packageWeightRules: () => rules,
      ...(wired.restClosureReasons ? { restClosureReasons: wired.restClosureReasons } : {}),
    },
  };
  return {
    depth: new ReceivingDepthController(deps),
    purchasing: new PurchasingController(deps),
  };
}

function hostDeps(): Omit<PurchasingDeps, 'ports'> {
  return {
    db: database.app,
    catalogue,
    resolver: database.resolver,
    storage: new InMemoryObjectStorage(),
    businessDateOf: () => Promise.resolve(HOST_BUSINESS_DATE),
  };
}

function request(): PurchasingRequest {
  const { user, branch } = home();
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: branch.id,
    },
  };
}

function issueBody(expectedReceiptId: string, overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    expectedReceiptId,
    vehicleRef: 'VEH-0001',
    driverName: 'Sample Driver',
    sealRef: null,
    ...overrides,
  };
}

function weightBody(goodsReceiptId: string, packageId: string, overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId,
    packageId,
    grossWeight: { value: '9', unit: 'KGM' },
    reasonCode: null,
    ...overrides,
  };
}

function unitBody(goodsReceiptId: string, packageId: string) {
  return {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId,
    packageId,
    attributes: [],
    pallet: { code: 'PAL-1', typeKey: 'pallet' },
  };
}

function closeBody(goodsReceiptId: string) {
  return {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId,
    palletCode: 'PAL-1',
  };
}

function confirmBody(goodsReceiptId: string) {
  return {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId,
    expectedVersion: 1,
  };
}

/** The business refusal a route throws, as the filter turns it into an HTTP answer. */
async function answerOf(call: Promise<unknown>) {
  const failure = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(failure instanceof WriteError)) {
    throw new Error('the route was expected to refuse with a write error');
  }
  return httpWriteFailure(failure);
}

/** A submitted expected receipt with two packages declared at 10 KGM, and a draft goods receipt over it. */
async function submittedWithDraft() {
  const { purchasing } = controllers();
  const lineIds = await placeOrder(directory, parties);
  const expectedReceiptId = await submitWithPackages(directory, parties, lineIds);
  const saved = await purchasing.saveDraft(
    request(),
    draftBody(parties, lineIds, { expectedReceiptId }),
  );
  const [packageId] = await declaredPackageIds();
  if (!packageId) {
    throw new Error('the expected receipt needs a package');
  }
  return { expectedReceiptId, goodsReceiptId: saved.data.goodsReceiptId, packageId };
}

async function createGatePassSeries(): Promise<void> {
  const { user, tenant, company } = home();
  const series = { tenantId: tenant.id, actorId: user.id, companyId: company.id };
  await asUser(database, user, (tx) =>
    saveSeries(tx, { ...series, documentType: 'gate_pass', template: 'GP-{seq:5}' }),
  );
}

describe('receiving depth routes through the controller', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    await createGatePassSeries();
  });

  it('RCV-T10 TC2 takes a package from gate pass to a confirmed receipt, refusing the confirm until the weight has a reason', async () => {
    const { depth, purchasing } = controllers();
    const { expectedReceiptId, goodsReceiptId, packageId } = await submittedWithDraft();

    const issued = await depth.issueGatePass(request(), issueBody(expectedReceiptId));
    expect(issued.data).toMatchObject({ number: 'GP-00001' });
    expect(gatePassCode.safeParse(issued.data.passCode).success).toBe(true);

    const sheet = await depth.gatePassSheet(request(), expectedReceiptId);
    expect(sheet.data.gatePass).toMatchObject({
      gatePassId: issued.data.gatePassId,
      vehicleRef: 'VEH-0001',
    });
    const found = await depth.gatePassLookup(request(), issued.data.passCode.toUpperCase());
    expect(found.data).toEqual(sheet.data);

    const weighed = await depth.recordPackageWeight(
      request(),
      goodsReceiptId,
      weightBody(goodsReceiptId, packageId),
    );
    expect(weighed.data).toMatchObject({ packageId, result: 'under' });

    const packages = await depth.receivedPackages(request(), goodsReceiptId);
    expect(packages.data.reasonsMissing).toBe(1);
    expect(packages.data.rows.find((row) => row.packageId === packageId)?.weighing).toMatchObject({
      result: 'under',
      reason: null,
    });
    expect((await depth.packageWeightReasons()).data.rows).toEqual(rules.reasons);

    const refused = await answerOf(
      purchasing.confirm(request(), goodsReceiptId, confirmBody(goodsReceiptId)),
    );
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe(packageWeightErrors.reasonMissing.code);

    await depth.recordPackageWeight(
      request(),
      goodsReceiptId,
      weightBody(goodsReceiptId, packageId, { reasonCode: 'moisture' }),
    );
    expect((await depth.receivedPackages(request(), goodsReceiptId)).data.reasonsMissing).toBe(0);
    const confirmed = await purchasing.confirm(
      request(),
      goodsReceiptId,
      confirmBody(goodsReceiptId),
    );
    expect(confirmed.data).toMatchObject({ status: 'confirmed', goodsReceiptId });
  });

  it('RCV-T10 TC2 refuses a weighing whose body names another goods receipt than the address', async () => {
    const { depth } = controllers();
    const { goodsReceiptId, packageId } = await submittedWithDraft();
    await expect(
      depth.recordPackageWeight(request(), uuidv7(), weightBody(goodsReceiptId, packageId)),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
  });

  it('PUR-FA03 TC1 records a scanned unit through the route and answers with its pallet', async () => {
    const { depth } = controllers();
    const { goodsReceiptId, packageId } = await submittedWithDraft();

    const recorded = await depth.recordReceivedUnit(
      request(),
      goodsReceiptId,
      unitBody(goodsReceiptId, packageId),
    );

    expect(recorded.data).toMatchObject({
      goodsReceiptId,
      packageId,
      pallet: { code: 'PAL-1', typeKey: 'pallet', unitCount: 1 },
    });
  });

  it('PUR-FA03 TC3 answers 422 with the code for a package already received', async () => {
    const { depth } = controllers();
    const { goodsReceiptId, packageId } = await submittedWithDraft();
    await depth.recordReceivedUnit(request(), goodsReceiptId, unitBody(goodsReceiptId, packageId));

    const answer = await answerOf(
      depth.recordReceivedUnit(request(), goodsReceiptId, unitBody(goodsReceiptId, packageId)),
    );

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(receivedUnitErrors.packageAlreadyReceived.code);
  });

  it('PUR-FA03 TC8 refuses a scan whose body names another goods receipt than the address', async () => {
    const { depth } = controllers();
    const { goodsReceiptId, packageId } = await submittedWithDraft();

    const answer = await answerOf(
      depth.recordReceivedUnit(request(), uuidv7(), unitBody(goodsReceiptId, packageId)),
    );

    expect(answer.status).toBe(400);
    expect(answer.body.fields).toMatchObject([{ field: 'goodsReceiptId' }]);
  });

  it('PUR-FA05 TC1 reads the units of a goods receipt with none received through the controller', async () => {
    const { depth } = controllers();
    const { goodsReceiptId } = await submittedWithDraft();

    const read = await depth.receivedUnits(request(), goodsReceiptId);

    expect(read.data).toEqual({ goodsReceiptId, units: [], pallets: [] });
  });

  it('PUR-FA04 TC1 closes a pallet through the route and answers with its unit count', async () => {
    const { depth } = controllers();
    const { goodsReceiptId, packageId } = await submittedWithDraft();
    await depth.recordReceivedUnit(request(), goodsReceiptId, unitBody(goodsReceiptId, packageId));

    const closed = await depth.closePallet(request(), goodsReceiptId, closeBody(goodsReceiptId));

    expect(closed.data).toMatchObject({ goodsReceiptId, palletCode: 'PAL-1', unitCount: 1 });
  });

  it('PUR-FA04 TC3 answers 422 with the code for a pallet not on the receipt', async () => {
    const { depth } = controllers();
    const { goodsReceiptId } = await submittedWithDraft();

    const answer = await answerOf(
      depth.closePallet(request(), goodsReceiptId, closeBody(goodsReceiptId)),
    );

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(receivedUnitErrors.palletNotOnReceipt.code);
  });

  it('PUR-FA04 TC4 refuses a close whose body names another goods receipt than the address', async () => {
    const { depth } = controllers();
    const { goodsReceiptId } = await submittedWithDraft();

    const answer = await answerOf(
      depth.closePallet(request(), uuidv7(), closeBody(goodsReceiptId)),
    );

    expect(answer.status).toBe(400);
    expect(answer.body.fields).toMatchObject([{ field: 'goodsReceiptId' }]);
  });

  it('RCV-T10 TC3 answers 422 with the code for a second pass for one expected receipt', async () => {
    const { depth } = controllers();
    const { expectedReceiptId } = await submittedWithDraft();
    await depth.issueGatePass(request(), issueBody(expectedReceiptId));

    const answer = await answerOf(depth.issueGatePass(request(), issueBody(expectedReceiptId)));

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(gatePassErrors.gatePassAlreadyIssued.code);
  });

  it('RCV-T10 TC3 answers 422 with the code for a pass for an expected receipt not submitted', async () => {
    const { depth } = controllers();
    const at = home();
    const draftReceiptId = await readAs(at.user, (tx) =>
      insertExpectedReceipt(tx, { tenant: at.tenant, branchId: at.branch.id }, { status: 'draft' }),
    );

    const answer = await answerOf(depth.issueGatePass(request(), issueBody(draftReceiptId)));

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(gatePassErrors.expectedReceiptNotSubmitted.code);
  });

  it.each([
    [
      'a package of no receipt',
      () => ({ packageId: uuidv7() }),
      packageWeightErrors.packageNotOnReceipt.code,
    ],
    [
      'a weight in another unit',
      () => ({ grossWeight: { value: '9000', unit: 'GRM' } }),
      packageWeightErrors.weightUnitDiffers.code,
    ],
    [
      'a reason for a weight within tolerance',
      () => ({ grossWeight: { value: '10', unit: 'KGM' }, reasonCode: 'moisture' }),
      packageWeightErrors.reasonNotNeeded.code,
    ],
    [
      'a reason the edition does not list',
      () => ({ reasonCode: 'not_a_reason' }),
      packageWeightErrors.reasonUnknown.code,
    ],
  ])('RCV-T10 TC3 answers 422 with the code for %s', async (_scenario, overrides, code) => {
    const { depth } = controllers();
    const { goodsReceiptId, packageId } = await submittedWithDraft();

    const answer = await answerOf(
      depth.recordPackageWeight(
        request(),
        goodsReceiptId,
        weightBody(goodsReceiptId, packageId, overrides()),
      ),
    );

    expect(answer.status).toBe(422);
    expect(answer.body.code).toBe(code);
  });

  it('RCV-T10 TC3 answers 409 idempotency_conflict when a command id returns with another payload', async () => {
    const { depth } = controllers();
    const { expectedReceiptId } = await submittedWithDraft();
    const commandId = uuidv7();
    await depth.issueGatePass(request(), issueBody(expectedReceiptId, { commandId }));

    const answer = await answerOf(
      depth.issueGatePass(
        request(),
        issueBody(expectedReceiptId, { commandId, vehicleRef: 'VEH-0002' }),
      ),
    );

    expect(answer.status).toBe(409);
    expect(answer.body.code).toBe('idempotency_conflict');
  });

  it.each([
    ['not a code', 'ER-00001'],
    ['no code at all', undefined],
  ])('RCV-T10 TC4 answers 400 naming code for a lookup with %s', async (_scenario, code) => {
    const { depth } = controllers();

    const answer = await answerOf(depth.gatePassLookup(request(), code));

    expect(answer.status).toBe(400);
    expect(answer.body.fields).toMatchObject([{ field: 'code' }]);
  });

  it('RCV-T10 TC4 answers 404 for a well-formed code no pass holds', async () => {
    const { depth } = controllers();

    const answer = await answerOf(depth.gatePassLookup(request(), `gp-${randomUUID()}`));

    expect(answer.status).toBe(404);
  });

  it('#2098 TC4 lists the rest closure reasons in the pack order through the route', () => {
    const { depth } = controllers({ restClosureReasons: () => restReasons });

    expect(depth.restClosureReasons().data.rows).toEqual(restReasons);
  });

  it('#2098 TC5 lists no rest closure reasons when the host wires none', () => {
    const { depth } = controllers();

    expect(depth.restClosureReasons().data.rows).toEqual([]);
  });
});
