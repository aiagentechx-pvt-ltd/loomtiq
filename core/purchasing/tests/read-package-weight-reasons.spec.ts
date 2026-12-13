import { readPackageWeightReasons } from '../application/read-package-weight-reasons';

describe('package weight reasons read', () => {
  it('RCV-T06 TC4 lists the reasons in the pack order', () => {
    const reasons = [
      { code: 'moisture', label: 'Moisture' },
      { code: 'damaged_package', label: 'Damaged package' },
      { code: 'declared_wrongly', label: 'Declared wrongly' },
    ];
    const read = readPackageWeightReasons({
      packageWeightRules: () => ({
        grossWeightTolerance: { overPercent: '2', underPercent: '2' },
        reasons,
      }),
    });
    expect(read.rows).toEqual(reasons);
  });

  it('RCV-T06 TC4 lists no reasons when the host wires no weight rules', () => {
    expect(readPackageWeightReasons({}).rows).toEqual([]);
  });
});
