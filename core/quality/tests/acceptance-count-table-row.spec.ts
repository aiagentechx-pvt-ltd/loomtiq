import { splitSampleSize, UnlistedClassError, withTableRow } from '../domain';

describe('the numbers of a sampling table in the parameters of acceptance_count', () => {
  const row = { accept: { class_x: 1 }, reject: { class_x: 2 } };

  it('#2051 TC1 fill a class that has none and replace those a class has', () => {
    expect(withTableRow({ classes: { class_x: {} } }, row)).toEqual({
      classes: { class_x: { accept: 1, reject: 2 } },
    });
    expect(withTableRow({ classes: { class_x: { accept: 5, reject: 9 } } }, row)).toEqual({
      classes: { class_x: { accept: 1, reject: 2 } },
    });
  });

  it('#2051 TC1 leave a class the row does not name as it is', () => {
    const own = { accept: 0, reject: 1 };
    expect(withTableRow({ classes: { class_x: {}, class_y: own } }, row)).toEqual({
      classes: { class_x: { accept: 1, reject: 2 }, class_y: own },
    });
  });

  it('#2051 TC7 are refused for a class the parameters do not list, naming it', () => {
    expect(() => withTableRow({ classes: { class_y: {} } }, row)).toThrow(UnlistedClassError);
    expect(() => withTableRow({ classes: { class_y: {} } }, row)).toThrow('"class_x"');
  });

  it('#2051 TC7 are refused when a class is left without numbers', () => {
    expect(() => withTableRow({ classes: { class_x: {}, class_y: {} } }, row)).toThrow('class_y');
  });
});

describe('the sample size of a table row over several lots', () => {
  it.each([
    { sampleSize: 13, lotSizes: [30, 90], split: [3, 10] },
    { sampleSize: 13, lotSizes: [120], split: [13] },
    { sampleSize: 4, lotSizes: [5, 5, 5], split: [2, 1, 1] },
    { sampleSize: 6, lotSizes: [2, 4], split: [2, 4] },
  ])(
    '#2051 TC4 spreads $sampleSize over lots of $lotSizes units as $split',
    ({ sampleSize, lotSizes, split }) => {
      expect(splitSampleSize(sampleSize, lotSizes)).toEqual(split);
    },
  );

  it('#2051 TC5 gives every lot one, though the size is smaller than the number of lots', () => {
    expect(splitSampleSize(2, [1, 1, 1])).toEqual([1, 1, 1]);
  });
});
