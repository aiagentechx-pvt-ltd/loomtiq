import fc from 'fast-check';
import { csvCell, isFormulaLike, neutralizeFormula, toCsv } from '../src';

describe('neutralizeFormula', () => {
  it.each([
    ['-5', '-5'],
    ['-12.50', '-12.50'],
    ['+3%', '+3%'],
    ['+91 80 4058', '+91 80 4058'],
    ['- Large boxes', '- Large boxes'],
    ['Main Branch', 'Main Branch'],
    ['=1+1', "'=1+1"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['+A1', "'+A1"],
    ['-2+3*cmd|x', "'-2+3*cmd|x"],
    ['\t=1', "'\t=1"],
    ['\rtext', "'\rtext"],
    ['\u200B=1', "'\u200B=1"],
    ['＝SUM(A1)', "'＝SUM(A1)"],
    ["-cmd|' /C calc'!A0", "'-cmd|' /C calc'!A0"],
  ])('%j becomes %j', (input, output) => {
    expect(isFormulaLike(input)).toBe(output !== input);
    expect(neutralizeFormula(input)).toBe(output);
    expect(neutralizeFormula(neutralizeFormula(input))).toBe(output);
  });

  it('does not trim the value it writes', () => {
    expect(neutralizeFormula(' =1+1')).toBe("' =1+1");
    expect(neutralizeFormula('-12.50 ')).toBe('-12.50 ');
  });
});

describe('csvCell and toCsv', () => {
  it('writes numbers and booleans unchanged and blanks for null', () => {
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(0.5)).toBe('0.5');
    expect(csvCell(true)).toBe('true');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('quotes the delimiter, quotes and line breaks after neutralizing', () => {
    expect(csvCell('Cotton yarn, coarse')).toBe('"Cotton yarn, coarse"');
    expect(csvCell('Widget "live" pack')).toBe('"Widget ""live"" pack"');
    expect(csvCell('Starter\nfeed')).toBe('"Starter\nfeed"');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('a;b', ';')).toBe('"a;b"');
    expect(csvCell('a,b', ';')).toBe('a,b');
    expect(csvCell('\t=1', '\t')).toBe(`"'\t=1"`);
  });

  it('neutralizes header labels too and ends every line', () => {
    expect(toCsv(['=Code', 'Name'], [['G-01', 'Main warehouse']])).toBe(
      "'=Code,Name\r\nG-01,Main warehouse\r\n",
    );
    expect(toCsv(undefined, [[1, 'a']], { lineEnding: '\n', byteOrderMark: true })).toBe(
      '\uFEFF1,a\n',
    );
  });

  it('refuses a delimiter that would break the file', () => {
    for (const delimiter of ['', ',,', '"', "'", '\n', '\r']) {
      expect(() => toCsv(['a'], [], { delimiter })).toThrow(/delimiter/);
    }
  });
});

/** Invisible prefixes a spreadsheet skips before reading a formula. */
const INVISIBLE = fc.constantFrom(
  '',
  ' ',
  '\u00A0',
  '\u200B',
  '\u200D',
  '\u2060',
  '\uFEFF',
  '  \u200C',
);
const TRIGGER = fc.constantFrom('=', '@', '＝', '＠');
const cellText = fc.oneof(
  fc.string(),
  fc
    .tuple(INVISIBLE, fc.constantFrom('=', '@', '＝', '＠', '\t', '\r'), fc.string())
    .map(([a, b, c]) => a + b + c),
  fc
    .tuple(INVISIBLE, fc.constantFrom('+', '-', '＋', '－'), fc.string())
    .map(([a, b, c]) => a + b + c),
);

describe('formula rule (properties)', () => {
  it('always neutralizes = or @ after invisible characters, and a leading tab or CR', () => {
    fc.assert(
      fc.property(INVISIBLE, TRIGGER, fc.string(), (prefix, trigger, rest) => {
        const value = prefix + trigger + rest;
        expect(neutralizeFormula(value)).toBe(`'${value}`);
      }),
    );
    fc.assert(
      fc.property(fc.constantFrom('\t', '\r'), fc.string(), (first, rest) => {
        expect(neutralizeFormula(first + rest)).toBe(`'${first}${rest}`);
      }),
    );
  });

  it('output is never formula-like, is idempotent, and adds at most one quote', () => {
    fc.assert(
      fc.property(cellText, (value) => {
        const once = neutralizeFormula(value);
        expect(isFormulaLike(once)).toBe(false);
        expect(neutralizeFormula(once)).toBe(once);
        expect(once === value || once === `'${value}`).toBe(true);
      }),
    );
  });

  it('leaves plain signed numbers alone', () => {
    const signedNumber = fc
      .tuple(
        fc.constantFrom('+', '-'),
        fc.constantFrom('', '$', '€', '£'),
        fc.nat(1_000_000).map(String),
        fc.option(
          fc.nat(99).map((hundredths) => `.${hundredths}`),
          { nil: '' },
        ),
        fc.constantFrom('', '%'),
      )
      .map((parts) => parts.join(''));
    fc.assert(
      fc.property(signedNumber, (value) => {
        expect(neutralizeFormula(value)).toBe(value);
      }),
    );
  });

  it('numbers and booleans are written exactly as String() gives them', () => {
    fc.assert(
      fc.property(fc.oneof(fc.double(), fc.integer(), fc.boolean()), (value) => {
        expect(csvCell(value)).toBe(String(value));
      }),
    );
  });
});
