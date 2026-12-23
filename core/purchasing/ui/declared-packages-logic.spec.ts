import { describe, expect, it } from 'vitest';
import { purchasingLimits } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import {
  blankPackage,
  lineQuantityOf,
  packageFieldKey,
  packageProblemsOf,
  sumOfPackages,
  type PackageDraft,
} from './declared-packages-logic';
import {
  blankReceiptHeader,
  commandProblems,
  quantityProblemsOf,
  refusalProblems,
  saveBodyOf,
} from './new-expected-receipt-logic';
import { openOrderLineSample, packageTypeSample } from './purchasing-sample';

const [first] = openOrderLineSample;
if (!first) throw new Error('The sample has no open order line.');
const { line } = first;
const lineId = line.purchaseOrderLineId;
const rules = { weightUnit: { code: 'KGM', decimals: 3 }, packageTypes: packageTypeSample };

const packageOf = (edit: Partial<PackageDraft>): PackageDraft => ({ ...blankPackage(), ...edit });
const packagesOf = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    packageOf({ label: `P-${index}`, typeKey: 'box', quantity: '1' }),
  );
const commandOf = (packages: readonly PackageDraft[]) => ({
  commandId: '0199b2a0-7c31-7abc-8def-500000000001',
  ...saveBodyOf(blankReceiptHeader, [{ line, typed: '100', packages }], rules),
});

describe('the quantity of a line with packages', () => {
  it('#39 TC1 is their exact sum, where binary numbers would drift', () => {
    const packages = [packageOf({ quantity: '0.1' }), packageOf({ quantity: ' 0.2 ' })];

    expect(sumOfPackages(packages)).toBe('0.3');
  });

  it.each(['', 'abc', '-1', '0', '05'])('#39 TC2 leaves out the quantity "%s"', (quantity) => {
    expect(sumOfPackages([packageOf({ quantity: '4' }), packageOf({ quantity })])).toBe('4');
  });

  it('#39 TC1 is the typed quantity while there are none', () => {
    expect(lineQuantityOf({ typed: ' 7 ', packages: [] })).toBe('7');
  });

  it('#39 TC3 501 packages are refused naming the most a line takes, and 500 are not', () => {
    const { declaredUnitsPerLineMax } = purchasingLimits;
    const problemsWith = (count: number) =>
      quantityProblemsOf([{ line, typed: '', packages: packagesOf(count) }], translate);

    expect(problemsWith(declaredUnitsPerLineMax + 1)).toEqual({
      [lineId]: 'A line takes at most 500 packages.',
    });
    expect(problemsWith(declaredUnitsPerLineMax)).toEqual({});
  });
});

describe('the rules of a package', () => {
  it('#39 TC3 a repeated number names the repeat, not the first, and empty numbers do not count', () => {
    const packages = ['A', '', 'A', ''].map((label) => packageOf({ label }));

    const problems = packageProblemsOf([{ line, typed: '', packages }], rules, translate);

    expect(Object.keys(problems)).toEqual([packageFieldKey(lineId, 2, 'label')]);
  });

  it('#39 TC2 an empty package breaks no rule until it is saved', () => {
    const chosen = [{ line, typed: '', packages: [blankPackage()] }];

    expect(packageProblemsOf(chosen, rules, translate)).toEqual({});
    expect(commandProblems(commandOf([blankPackage()]), translate)?.packages).toMatchObject({
      [packageFieldKey(lineId, 0, 'label')]: 'Enter a package number of at most 100 characters.',
      [packageFieldKey(lineId, 0, 'typeKey')]: 'Choose a package type.',
    });
  });

  it('#39 TC2 a net weight that is not a number is named at the net weight only', () => {
    const packages = [packageOf({ netWeight: '010', grossWeight: '11' })];

    expect(packageProblemsOf([{ line, typed: '', packages }], rules, translate)).toEqual({
      [packageFieldKey(lineId, 0, 'netWeight')]: 'Enter a number above zero, without separators.',
    });
  });

  it('#39 TC2 a quantity with more than 14 digits before the point is refused', () => {
    const packages = [packageOf({ quantity: '100000000000000' })];

    expect(packageProblemsOf([{ line, typed: '', packages }], rules, translate)).toEqual({
      [packageFieldKey(lineId, 0, 'quantity')]: 'Enter at most 14 digits before the decimal point.',
    });
  });

  it('#39 TC2 a lot that is too long is named at the lot', () => {
    const [draft] = packagesOf(1);
    const command = commandOf([{ ...blankPackage(), ...draft, lotCode: 'L'.repeat(101) }]);

    expect(commandProblems(command, translate)?.packages).toEqual({
      [packageFieldKey(lineId, 0, 'lotCode')]: 'Enter at most 100 characters.',
    });
  });
});

describe('a refusal at a package', () => {
  it.each([
    { field: 'lines.0.units.1.grossWeight', at: 'grossWeight' },
    { field: 'lines[0].units[1].grossWeight.unit', at: 'grossWeight' },
    { field: 'lines.0.units.1.quantity', at: 'quantity' },
    { field: 'lines.0.units.1.attributes', at: 'typeKey' },
  ] as const)('#39 TC5 $field is shown at the $at of the second package', ({ field, at }) => {
    const refusal = {
      code: 'WRITE-001',
      message: 'General words.',
      fields: [{ field, message: 'Field words.' }],
    };

    const problems = refusalProblems(
      refusal,
      { command: commandOf(packagesOf(2)), isOnForm: true },
      translate,
    );

    expect(problems.packages).toEqual({ [packageFieldKey(lineId, 1, at)]: 'Field words.' });
    expect(problems.lines).toEqual({});
  });
});
