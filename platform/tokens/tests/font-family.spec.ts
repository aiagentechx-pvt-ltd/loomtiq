import { fontFamily } from '../src/palette-fills';

describe('fontFamily', () => {
  it('#556 TC1 puts Nunito first and the four Noto script families after it', () => {
    const families = fontFamily.split(', ');
    expect(families.slice(0, 2)).toEqual(['"Nunito Variable"', '"Nunito"']);
    expect(families.slice(2, 6)).toEqual([
      '"Noto Sans Sinhala Variable"',
      '"Noto Sans Tamil Variable"',
      '"Noto Sans Bengali Variable"',
      '"Noto Sans Devanagari Variable"',
    ]);
    expect(families.at(-1)).toBe('sans-serif');
  });
});
