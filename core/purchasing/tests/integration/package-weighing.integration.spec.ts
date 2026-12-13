import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, WriteErrorCode } from '@loomtiq/write';
import { recordPackageWeightCommand, type PackageWeightRules } from '../../index';
import { goodsReceiptPackageWeight } from '../../infra/declared-package-schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
  UnitList,
} from './command-fixture';
import {
  insertDeclaredPackage,
  insertDocumentChain,
  insertGoodsReceipt,
  writerAt,
} from './purchasing-fixtures';

const directory = new Directory();
const rules: PackageWeightRules = {
  grossWeightTolerance: { overPercent: '2', underPercent: '2' },
  reasons: [{ code: 'moisture', label: 'Moisture' }],
};

interface WeighedReceipt {
  goodsReceiptId: string;
  packageId: string;
  otherReceiptPackageId: string;
  confirmedReceiptId: string;
}

/** A draft receipt with one package declared at `declared`, a package of another expected receipt, and a confirmed receipt. */
async function setUpReceipt(
  declared: { value: string; unit: string } | null,
): Promise<WeighedReceipt> {
  const writer = writerAt(home().tenant, 0);
  return readAs(home().user, async (tx) => {
    const chain = await insertDocumentChain(tx, writer);
    const packageId = await insertDeclaredPackage(tx, writer, {
      expectedReceiptId: chain.expectedReceiptId,
      expectedReceiptLineId: chain.expectedLineId,
      label: 'PKG-000001',
      typeKey: 'box',
      quantityUnit: 'EA',
      grossWeightValue: declared?.value ?? null,
      grossWeightUnit: declared?.unit ?? null,
    });
    const other = await insertDocumentChain(tx, writer);
    const otherReceiptPackageId = await insertDeclaredPackage(tx, writer, {
      expectedReceiptId: other.expectedReceiptId,
      expectedReceiptLineId: other.expectedLineId,
      label: 'PKG-000002',
      typeKey: 'box',
      quantityUnit: 'EA',
      grossWeightValue: '31',
      grossWeightUnit: 'KGM',
    });
    const confirmedReceiptId = await insertGoodsReceipt(tx, writer, {
      expectedReceiptId: chain.expectedReceiptId,
      status: 'confirmed',
      number: 'GRN-00099',
    });
    return {
      goodsReceiptId: chain.receiptId,
      packageId,
      otherReceiptPackageId,
      confirmedReceiptId,
    };
  });
}

interface WeighingBody {
  goodsReceiptId: string;
  packageId: string;
  grossWeight: { value: string; unit: string };
  reasonCode?: string | null;
  commandId?: string;
}

function weighingBody(body: WeighingBody) {
  return {
    commandId: body.commandId ?? uuidv7(),
    businessDate: '2026-12-02',
    goodsReceiptId: body.goodsReceiptId,
    packageId: body.packageId,
    grossWeight: body.grossWeight,
    reasonCode: body.reasonCode ?? null,
  };
}

async function weigh(
  body: WeighingBody,
  who: { granted?: readonly string[]; withRules?: boolean } = {},
) {
  const at = home();
  const { granted = ALL_KEYS, withRules = true } = who;
  const units = new UnitList();
  units.add('GRM', 6);
  const options = optionsFor(at, directory, { granted, units });
  const wired = withRules
    ? { ...options, ports: { ...options.ports, packageWeightRules: () => rules } }
    : options;
  return executeCommand(
    await callerWith(at.user, granted),
    recordPackageWeightCommand(wired),
    weighingBody(body),
  );
}

function storedWeighings(goodsReceiptId: string) {
  return readAs(home().user, (tx) =>
    tx
      .select()
      .from(goodsReceiptPackageWeight)
      .where(eq(goodsReceiptPackageWeight.goodsReceiptId, goodsReceiptId))
      .orderBy(goodsReceiptPackageWeight.id),
  );
}

const kilograms = (value: string) => ({ value, unit: 'KGM' });

describe('purchasing package weighing', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('RCV-T05 TC1 stores a weight under tolerance with the declared weight, the tolerance and an audit row', async () => {
    const { goodsReceiptId, packageId } = await setUpReceipt(kilograms('31.0'));
    const weighed = await weigh({ goodsReceiptId, packageId, grossWeight: kilograms('30.2') });
    expect(weighed.data).toMatchObject({ goodsReceiptId, packageId, result: 'under' });
    const [row] = await storedWeighings(goodsReceiptId);
    expect(row).toMatchObject({
      id: weighed.data.weighingId,
      expectedReceiptUnitId: packageId,
      grossWeightValue: '30.200000',
      grossWeightUnit: 'KGM',
      declaredGrossWeightValue: '31.000000',
      declaredGrossWeightUnit: 'KGM',
      overPercent: '2.000000',
      underPercent: '2.000000',
      result: 'under',
      reasonCode: null,
    });
    expect(await auditedValues(home().user, weighed.data.weighingId, 'result')).toEqual(['under']);
  });

  it('RCV-T05 TC1 keeps the reason of a weight beyond tolerance', async () => {
    const { goodsReceiptId, packageId } = await setUpReceipt(kilograms('31.0'));
    await weigh({
      goodsReceiptId,
      packageId,
      grossWeight: kilograms('30.2'),
      reasonCode: 'moisture',
    });
    const [row] = await storedWeighings(goodsReceiptId);
    expect(row?.reasonCode).toBe('moisture');
  });

  it('RCV-T05 TC2 adds a second row when the package is weighed again and leaves the first unchanged', async () => {
    const { goodsReceiptId, packageId } = await setUpReceipt(kilograms('31.0'));
    await weigh({ goodsReceiptId, packageId, grossWeight: kilograms('30.2') });
    const [first] = await storedWeighings(goodsReceiptId);
    await weigh({ goodsReceiptId, packageId, grossWeight: kilograms('30.9') });
    const rows = await storedWeighings(goodsReceiptId);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === first?.id)).toEqual(first);
    expect(rows.map((row) => row.result).sort()).toEqual(['under', 'within']);
  });

  it('RCV-T05 TC3 records a package with no declared gross weight as not checked and refuses a reason', async () => {
    const { goodsReceiptId, packageId } = await setUpReceipt(null);
    const weighed = await weigh({ goodsReceiptId, packageId, grossWeight: kilograms('30.2') });
    expect(weighed.data.result).toBe('not_checked');
    const [row] = await storedWeighings(goodsReceiptId);
    expect(row).toMatchObject({
      result: 'not_checked',
      declaredGrossWeightValue: null,
      overPercent: null,
      underPercent: null,
    });
    await expect(
      weigh({
        goodsReceiptId,
        packageId,
        grossWeight: kilograms('30.2'),
        reasonCode: 'moisture',
      }),
    ).rejects.toMatchObject({ refusalCode: 'package_weight_reason_not_needed' });
    expect(await storedWeighings(goodsReceiptId)).toHaveLength(1);
  });

  it.each([
    ['a weight in grams for a package declared in kilograms', 'weight_unit_differs'],
    ['a weight in metres', 'unit_not_allowed'],
    ['an unknown reason', 'package_weight_reason_unknown'],
    ['a reason on a weight within tolerance', 'package_weight_reason_not_needed'],
    ['a package of another expected receipt', 'package_not_on_receipt'],
  ])('RCV-T05 TC4 refuses %s with %s', async (scenario, code) => {
    const { goodsReceiptId, packageId, otherReceiptPackageId } = await setUpReceipt(
      kilograms('31.0'),
    );
    const bodies: Record<string, WeighingBody> = {
      weight_unit_differs: {
        goodsReceiptId,
        packageId,
        grossWeight: { value: '30200', unit: 'GRM' },
      },
      unit_not_allowed: { goodsReceiptId, packageId, grossWeight: { value: '30.2', unit: 'MTR' } },
      package_weight_reason_unknown: {
        goodsReceiptId,
        packageId,
        grossWeight: kilograms('30.2'),
        reasonCode: 'rain',
      },
      package_weight_reason_not_needed: {
        goodsReceiptId,
        packageId,
        grossWeight: kilograms('30.9'),
        reasonCode: 'moisture',
      },
      package_not_on_receipt: {
        goodsReceiptId,
        packageId: otherReceiptPackageId,
        grossWeight: kilograms('30.9'),
      },
    };
    const body = bodies[code];
    if (!body) {
      throw new Error(`no body for ${scenario}`);
    }
    await expect(weigh(body)).rejects.toMatchObject({ refusalCode: code });
    expect(await storedWeighings(goodsReceiptId)).toHaveLength(0);
  });

  it('RCV-T05 TC4 refuses a confirmed receipt as not a draft', async () => {
    const { confirmedReceiptId, packageId } = await setUpReceipt(kilograms('31.0'));
    await expect(
      weigh({ goodsReceiptId: confirmedReceiptId, packageId, grossWeight: kilograms('30.9') }),
    ).rejects.toMatchObject({ code: WriteErrorCode.invalid });
    expect(await storedWeighings(confirmedReceiptId)).toHaveLength(0);
  });

  it('RCV-T05 TC5 records a declared package as not checked when the edition gives no tolerance', async () => {
    const { goodsReceiptId, packageId } = await setUpReceipt(kilograms('31.0'));
    const weighed = await weigh(
      { goodsReceiptId, packageId, grossWeight: kilograms('20') },
      { withRules: false },
    );
    expect(weighed.data.result).toBe('not_checked');
    const [row] = await storedWeighings(goodsReceiptId);
    expect(row).toMatchObject({ result: 'not_checked', overPercent: null, underPercent: null });
  });

  it('RCV-T05 TC6 stores one row when the same command id and payload arrive twice and refuses a different payload', async () => {
    const { goodsReceiptId, packageId } = await setUpReceipt(kilograms('31.0'));
    const commandId = uuidv7();
    const body = { goodsReceiptId, packageId, grossWeight: kilograms('30.2'), commandId };
    const first = await weigh(body);
    const again = await weigh(body);
    expect(again.data).toEqual(first.data);
    expect(await storedWeighings(goodsReceiptId)).toHaveLength(1);
    await expect(weigh({ ...body, grossWeight: kilograms('30.9') })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
    expect(await storedWeighings(goodsReceiptId)).toHaveLength(1);
  });

  it('RCV-T05 TC7 refuses a caller without the save key and a caller whose scope omits the branch', async () => {
    const { goodsReceiptId, packageId } = await setUpReceipt(kilograms('31.0'));
    const body = { goodsReceiptId, packageId, grossWeight: kilograms('30.2') };
    await expect(weigh(body, { granted: ['purchasing.goods-receipt.view'] })).rejects.toMatchObject(
      { code: 'AUTH-005' },
    );
    const at = home();
    const elsewhere = at.tenant.users.branch[1];
    if (!elsewhere) {
      throw new Error('the fixture needs a second branch user');
    }
    await expect(
      executeCommand(
        await callerWith(elsewhere),
        recordPackageWeightCommand(optionsFor(at, directory)),
        weighingBody(body),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await storedWeighings(goodsReceiptId)).toHaveLength(0);
  });
});
