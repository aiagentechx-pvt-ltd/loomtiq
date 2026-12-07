import { purchasingCommandErrors } from '@loomtiq/contracts';
import { declaredPackageRefusal } from '../application/declared-package';
import { fakePackagePorts } from './fake-package-ports';

const supplierLength = (value: string) => ({
  code: 'actual_length',
  value,
  unit: 'MTR',
  source: 'supplier' as const,
});

describe('a declared package is checked against the edition package types', () => {
  it('#110 TC2 refuses a package whose type is unknown', () => {
    expect(declaredPackageRefusal(fakePackagePorts, { typeKey: 'crate', attributes: [] })).toEqual(
      purchasingCommandErrors.packageTypeUnknown,
    );
  });

  it('#110 TC3 refuses a package that leaves out a required attribute', () => {
    expect(declaredPackageRefusal(fakePackagePorts, { typeKey: 'carton', attributes: [] })).toEqual(
      purchasingCommandErrors.packageAttributeMissing,
    );
  });

  it('#110 TC3 refuses a package with a value that does not fit its attribute', () => {
    expect(
      declaredPackageRefusal(fakePackagePorts, {
        typeKey: 'carton',
        attributes: [supplierLength('long')],
      }),
    ).toEqual(purchasingCommandErrors.packageAttributeInvalid);
  });

  it('#110 TC3 refuses an attribute the type does not have', () => {
    expect(
      declaredPackageRefusal(fakePackagePorts, {
        typeKey: 'box',
        attributes: [supplierLength('12')],
      }),
    ).toEqual(purchasingCommandErrors.packageAttributeInvalid);
  });

  it('#110 TC3 accepts a package of a known type with its required attributes', () => {
    expect(
      declaredPackageRefusal(fakePackagePorts, {
        typeKey: 'carton',
        attributes: [supplierLength('12.5')],
      }),
    ).toBeNull();
    expect(declaredPackageRefusal(fakePackagePorts, { typeKey: 'box', attributes: [] })).toBeNull();
  });
});
