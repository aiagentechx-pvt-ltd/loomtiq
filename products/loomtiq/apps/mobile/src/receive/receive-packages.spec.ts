import { declaredPackageFor, progressByType, supplierValuesText } from './receive-packages';

const declaredOf = (typeKey: string, packageCode: string, label: string) => ({
  typeKey,
  packageCode,
  label,
  lotCode: null,
  quantity: { value: '92.4', unit: 'M' },
  declaredGrossWeight: { value: '31.2', unit: 'KG' },
});
const withLot = (row: ReturnType<typeof declaredOf>, lotCode: string) => ({ ...row, lotCode });
const unitsOf = (typeKey: string, count: number) =>
  Array.from({ length: count }, () => ({ typeKey }));

const labels = new Map([
  ['roll', 'Rolls'],
  ['carton', 'Cartons'],
]);

describe('progress by package type', () => {
  it('APP-FA09 TC3 counts the units received of each declared type against the packages declared', () => {
    const declared = [
      ...Array.from({ length: 3 }, (_, i) => declaredOf('roll', `R-${i}`, `S-${i}`)),
      declaredOf('carton', 'C-1', 'SC-1'),
    ];
    expect(
      progressByType([...unitsOf('roll', 2), ...unitsOf('carton', 1)], declared, labels),
    ).toEqual([
      { typeKey: 'roll', label: 'Rolls', received: 2, declared: 3 },
      { typeKey: 'carton', label: 'Cartons', received: 1, declared: 1 },
    ]);
  });

  it('APP-FA09 TC3 a declared type with nothing received yet reads 0 received', () => {
    expect(progressByType([], [declaredOf('roll', 'R-1', 'S-1')], labels)).toEqual([
      { typeKey: 'roll', label: 'Rolls', received: 0, declared: 1 },
    ]);
  });

  it('APP-FA09 TC3 a type received and never declared has its own line with 0 declared', () => {
    expect(
      progressByType(unitsOf('carton', 3), [declaredOf('roll', 'R-1', 'S-1')], labels),
    ).toEqual([
      { typeKey: 'roll', label: 'Rolls', received: 0, declared: 1 },
      { typeKey: 'carton', label: 'Cartons', received: 3, declared: 0 },
    ]);
  });

  it('APP-FA09 TC3 a receipt with no declared package still shows the units received', () => {
    expect(progressByType(unitsOf('roll', 2), [], labels)).toEqual([
      { typeKey: 'roll', label: 'Rolls', received: 2, declared: 0 },
    ]);
  });

  it('APP-FA09 TC3 more received than declared keeps the real counts', () => {
    expect(progressByType(unitsOf('roll', 5), [declaredOf('roll', 'R-1', 'S-1')], labels)).toEqual([
      { typeKey: 'roll', label: 'Rolls', received: 5, declared: 1 },
    ]);
  });

  it('APP-FA09 TC3 a type the pack does not name shows by its key', () => {
    expect(progressByType(unitsOf('drum', 1), [], new Map())).toEqual([
      { typeKey: 'drum', label: 'drum', received: 1, declared: 0 },
    ]);
  });

  it('APP-FA09 TC3 nothing declared and nothing received has no line', () => {
    expect(progressByType([], [], labels)).toEqual([]);
  });
});

describe('the declared package a scan names', () => {
  const rows = [declaredOf('roll', 'R-0001', 'SUP-0002'), declaredOf('roll', 'R-0002', 'SUP-0001')];

  it('APP-FA09 TC4 finds a package by its code', () => {
    expect(declaredPackageFor(rows, 'R-0002')?.packageCode).toBe('R-0002');
  });

  it('APP-FA09 TC4 finds a package by the supplier label', () => {
    expect(declaredPackageFor(rows, 'SUP-0001')?.packageCode).toBe('R-0002');
  });

  it('APP-FA09 TC4 ignores case and outer spaces, as the server does for codes', () => {
    expect(declaredPackageFor(rows, '  r-0001 ')?.packageCode).toBe('R-0001');
    expect(declaredPackageFor(rows, ' sup-0002\n')?.packageCode).toBe('R-0001');
  });

  it('APP-FA09 TC4 a package code wins over another package whose label is the same text', () => {
    const clash = [declaredOf('roll', 'R-9', 'R-0001'), ...rows];
    expect(declaredPackageFor(clash, 'R-0001')?.packageCode).toBe('R-0001');
  });

  it('APP-FA09 TC4 a code that is not declared finds nothing', () => {
    expect(declaredPackageFor(rows, 'X-9')).toBeUndefined();
    expect(declaredPackageFor(rows, '   ')).toBeUndefined();
  });
});

describe('the supplier values line', () => {
  it('APP-FA09 TC4 puts the word lot before the lot code', () => {
    expect(
      supplierValuesText(
        withLot(declaredOf('roll', 'R-1', 'S-1'), 'L-2292'),
        (code) => `lot ${code}`,
      ),
    ).toBe('92.4 M · 31.2 KG · lot L-2292');
  });

  it('#988 TC1 writes the quantities with their unit symbols and without trailing zeros', () => {
    const roll = {
      ...declaredOf('roll', 'R-1', 'S-1'),
      quantity: { value: '92.400000', unit: 'MTR' },
      declaredGrossWeight: { value: '31.200000', unit: 'KGM' },
    };
    expect(supplierValuesText(roll, (code) => `lot ${code}`)).toBe('92.4 m · 31.2 kg');
  });

  it('APP-FA09 TC4 leaves out a lot and a weight the supplier did not give', () => {
    expect(
      supplierValuesText(
        { ...declaredOf('roll', 'R-1', 'S-1'), declaredGrossWeight: null },
        (code) => `lot ${code}`,
      ),
    ).toBe('92.4 M');
  });
});
