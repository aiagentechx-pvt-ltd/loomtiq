import { qualityReadPaths } from '../src/quality-request';
import {
  receivedPackagesSchema,
  receivingFindingSchema,
  recordPackageWeightSchema,
} from '../src/purchasing-package-weight';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const kilograms = { value: '31.2', unit: 'KGM' };
const tolerance = { overPercent: '2', underPercent: '2' };
const reason = { code: 'moisture', label: 'Moisture' };

const body = {
  commandId: id,
  businessDate: '2026-12-12',
  goodsReceiptId: id,
  packageId: id,
  grossWeight: kilograms,
};

const weighing = {
  weighingId: id,
  grossWeight: kilograms,
  result: 'under',
  difference: { value: '-0.8', unit: 'KGM' },
  differencePercent: '-2.6',
  tolerance,
  reason,
  weighedAt: '2026-12-12T08:30:00.000Z',
  weighedBy: { id, name: 'Clerk A' },
};
const packageRow = {
  packageId: id,
  packageCode: 'PKG-000001',
  label: 'ER-00001-1',
  typeKey: 'carton',
  lotCode: null,
  purchaseOrderLineId: id,
  quantity: { value: '10', unit: 'MTR' },
  declaredGrossWeight: { value: '32', unit: 'KGM' },
  weighing,
};
const unweighedRow = { ...packageRow, packageId: versionFourId, weighing: null };
const packagesRead = { goodsReceiptId: id, rows: [packageRow, unweighedRow], reasonsMissing: 0 };

const finding = {
  packageCode: 'PKG-000001',
  packageLabel: 'ER-00001-1',
  kind: 'gross_weight',
  declared: { value: '32', unit: 'KGM' },
  measured: kilograms,
  difference: { value: '-0.8', unit: 'KGM' },
  differencePercent: '-2.6',
  tolerance,
  result: 'under',
  reason,
};

const issuePaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('package weighing contract', () => {
  it('RCV-T00b TC1 parses a weight and defaults the reason to none', () => {
    const parsed = recordPackageWeightSchema.safeParse(body);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.reasonCode).toBeNull();
  });

  it.each([
    ['a weight of zero', { grossWeight: { value: '0', unit: 'KGM' } }, 'grossWeight.value'],
    [
      'a weight sent as a number',
      { grossWeight: { value: 31.2, unit: 'KGM' } },
      'grossWeight.value',
    ],
    ['a command id that is not UUIDv7', { commandId: versionFourId }, 'commandId'],
    ['a reason code with capitals', { reasonCode: 'Moisture' }, 'reasonCode'],
  ])('RCV-T00b TC2 refuses %s at its field', (_name, change, path) => {
    expect(issuePaths(recordPackageWeightSchema.safeParse({ ...body, ...change }))).toEqual([path]);
  });

  it('RCV-T00b TC3 parses a packages read with a weighed and an unweighed package', () => {
    expect(receivedPackagesSchema.safeParse(packagesRead).success).toBe(true);
  });

  it('#966 TC1 says per package whether its item is kept in handling units, and assumes yes when the read is silent', () => {
    const silent = receivedPackagesSchema.parse(packagesRead);
    expect(silent.rows.map((row) => row.keptInUnits)).toEqual(silent.rows.map(() => true));
    const [first, ...others] = packagesRead.rows;
    const told = receivedPackagesSchema.parse({
      ...packagesRead,
      rows: [{ ...first, keptInUnits: false }, ...others],
    });
    expect(told.rows[0]?.keptInUnits).toBe(false);
  });

  it('RCV-T00b TC3 refuses a negative count of reasons missing', () => {
    const parsed = receivedPackagesSchema.safeParse({ ...packagesRead, reasonsMissing: -1 });
    expect(issuePaths(parsed)).toEqual(['reasonsMissing']);
  });

  it('RCV-T00b TC4 refuses a finding that is within tolerance and accepts one that is over', () => {
    expect(issuePaths(receivingFindingSchema.safeParse({ ...finding, result: 'within' }))).toEqual([
      'result',
    ]);
    expect(receivingFindingSchema.safeParse({ ...finding, result: 'over' }).success).toBe(true);
  });

  it('RCV-T00b TC4 names the findings path of an inspection request', () => {
    expect(qualityReadPaths.findings).toBe('/v1/quality/requests/{requestId}/findings');
  });
});
