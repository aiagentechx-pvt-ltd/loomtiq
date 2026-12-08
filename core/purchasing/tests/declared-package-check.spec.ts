import { inventoryCommandErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { assertDeclaredPackages } from '../application/declared-package-check';
import type { PackageType, UnitRecord } from '../application/ports';
import { fakePackageTypes } from './fake-package-ports';

const tx = {} as AppDatabase;
const units: Record<string, UnitRecord> = {
  H87: { code: 'H87', standardCode: 'H87', decimals: 0, active: true },
  KGM: { code: 'KGM', standardCode: 'KGM', decimals: 6, active: true },
  MTR: { code: 'MTR', standardCode: 'MTR', decimals: 6, active: true },
  KG: { code: 'KG', standardCode: 'KGM', decimals: 3, active: true },
  M: { code: 'M', standardCode: 'MTR', decimals: 2, active: true },
};

const packageOf = (
  overrides: Partial<{
    label: string;
    typeKey: string;
    quantity: { value: string; unit: string };
    netWeight: { value: string; unit: string } | null;
    grossWeight: { value: string; unit: string } | null;
    attributes: { code: string; value: string; unit: string | null; source: 'supplier' }[];
  }> = {},
) => ({
  label: 'R-1',
  typeKey: 'box',
  quantity: { value: '4', unit: 'H87' },
  lotCode: null,
  netWeight: { value: '10', unit: 'KGM' },
  grossWeight: { value: '11', unit: 'KGM' },
  attributes: [] as { code: string; value: string; unit: string | null; source: 'supplier' }[],
  ...overrides,
});

const lineOf = (
  quantity: { value: string; unit: string },
  packages: ReturnType<typeof packageOf>[],
) => ({ quantity, units: packages });

function portsOf(packageTypes: readonly PackageType[] = fakePackageTypes) {
  return {
    packageTypes: () => packageTypes,
    lookupUnits: async (_tx: AppDatabase, codes: readonly string[]) => {
      const found = new Map<string, UnitRecord>();
      for (const code of codes) {
        const unit = units[code];
        if (unit) {
          found.set(code, unit);
        }
      }
      return found;
    },
  };
}

const check = (lines: ReturnType<typeof lineOf>[], packageTypes?: readonly PackageType[]) =>
  assertDeclaredPackages(portsOf(packageTypes), tx, lines);

describe('declared packages on an expected receipt save', () => {
  it('#35 TC2 refuses an unknown package type, naming the package and type', async () => {
    await expect(
      check([lineOf({ value: '4', unit: 'H87' }, [packageOf({ typeKey: 'crate' })])]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.packageTypeUnknown.code,
      fields: [{ field: 'lines.0.units.0.typeKey', message: expect.stringContaining('R-1') }],
    });
  });

  it('#35 TC3 refuses a wrong unit and too many decimals', async () => {
    await expect(
      check([
        lineOf({ value: '4', unit: 'H87' }, [packageOf({ quantity: { value: '4', unit: 'KGM' } })]),
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.unitNotAllowed.code,
      fields: [
        { field: 'lines.0.units.0.quantity', message: expect.stringMatching(/R-1.*KGM.*H87/) },
      ],
    });
    await expect(
      check([
        lineOf({ value: '12', unit: 'H87' }, [
          packageOf({ quantity: { value: '2.5', unit: 'H87' } }),
        ]),
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.tooManyDecimals.code,
      fields: [{ field: 'lines.0.units.0.quantity' }],
    });
  });

  it('#35 TC5 refuses when packages do not add up, naming the sum and the line', async () => {
    await expect(
      check([
        lineOf({ value: '12', unit: 'H87' }, [
          packageOf({ label: 'R-1', quantity: { value: '4', unit: 'H87' } }),
          packageOf({ label: 'R-2', quantity: { value: '4', unit: 'H87' } }),
          packageOf({ label: 'R-3', quantity: { value: '3', unit: 'H87' } }),
        ]),
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.packagesDoNotAddUp.code,
      fields: [{ field: 'lines.0.quantity', message: expect.stringMatching(/11.*12/) }],
    });
  });

  it('#35 TC6 refuses a package with attributes', async () => {
    await expect(
      check([
        lineOf({ value: '4', unit: 'H87' }, [
          packageOf({
            attributes: [{ code: 'shade', value: 'A', unit: null, source: 'supplier' }],
          }),
        ]),
      ]),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.units.0.attributes',
          message: inventoryCommandErrors.notSupportedYet.message,
        },
      ],
    });
  });

  it('#35 TC7 accepts a line with no packages', async () => {
    await expect(check([lineOf({ value: '12', unit: 'H87' }, [])])).resolves.toBeUndefined();
  });

  it('#35 TC9 refuses packages when the pack gives no types', async () => {
    await expect(
      check([lineOf({ value: '4', unit: 'H87' }, [packageOf()])], []),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.packageTypeUnknown.code,
    });
  });

  it('#297 TC1 refuses a weight in a length unit, naming the package and the field', async () => {
    await expect(
      check([
        lineOf({ value: '4', unit: 'H87' }, [
          packageOf({ netWeight: { value: '10', unit: 'MTR' }, grossWeight: null }),
        ]),
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.unitNotAllowed.code,
      fields: [{ field: 'lines.0.units.0.netWeight', message: expect.stringMatching(/R-1.*MTR/) }],
    });
    await expect(
      check([
        lineOf({ value: '4', unit: 'H87' }, [
          packageOf({ netWeight: null, grossWeight: { value: '11', unit: 'MTR' } }),
        ]),
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.unitNotAllowed.code,
      fields: [
        { field: 'lines.0.units.0.grossWeight', message: expect.stringMatching(/R-1.*MTR/) },
      ],
    });
  });

  it('#297 TC1 judges a weight by the standard code of the tenant unit', async () => {
    await expect(
      check([
        lineOf({ value: '4', unit: 'H87' }, [
          packageOf({
            netWeight: { value: '10', unit: 'KG' },
            grossWeight: { value: '11', unit: 'KG' },
          }),
        ]),
      ]),
    ).resolves.toBeUndefined();
    await expect(
      check([
        lineOf({ value: '4', unit: 'H87' }, [
          packageOf({ netWeight: { value: '10', unit: 'M' }, grossWeight: null }),
        ]),
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.unitNotAllowed.code,
      fields: [
        { field: 'lines.0.units.0.netWeight', message: expect.stringContaining('(R-1, M)') },
      ],
    });
  });

  it('#297 TC2 refuses gross below net with gross_below_net, and equal weights pass', async () => {
    await expect(
      check([
        lineOf({ value: '4', unit: 'H87' }, [
          packageOf({
            netWeight: { value: '12', unit: 'KGM' },
            grossWeight: { value: '11', unit: 'KGM' },
          }),
        ]),
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.grossBelowNet.code,
      fields: [{ field: 'lines.0.units.0.grossWeight', message: expect.stringContaining('R-1') }],
    });
    await expect(
      check([
        lineOf({ value: '4', unit: 'H87' }, [
          packageOf({
            netWeight: { value: '10', unit: 'KGM' },
            grossWeight: { value: '10', unit: 'KGM' },
          }),
        ]),
      ]),
    ).resolves.toBeUndefined();
  });
});
