import { NumberingError, parseTemplate, renderTemplate, type RenderContext } from '../src';

function render(template: string, overrides: Partial<RenderContext> = {}): string {
  return renderTemplate(parseTemplate(template), {
    prefix: 'SO',
    sequence: 7,
    fiscalYearEndYear: 2027,
    branchCode: '1002',
    companyCode: 'DF',
    ...overrides,
  });
}

function codeOf(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof NumberingError ? error.code : 'other';
  }
}

describe('number templates', () => {
  it('expresses the customer example SO20/1002/1', () => {
    expect(render('{prefix}{fy:yy}/{branch}/{seq}', { fiscalYearEndYear: 2020, sequence: 1 })).toBe(
      'SO20/1002/1',
    );
  });

  it('renders every token', () => {
    expect(render('{company}-{prefix}-{fy:yyyy}-{seq:6}')).toBe('DF-SO-2027-000007');
    expect(render('{fy:yy}{seq:3}')).toBe('27007');
    expect(render('{seq:2}', { sequence: 12345 })).toBe('12345');
  });

  it('refuses a template with no sequence or two', () => {
    expect(codeOf(() => parseTemplate('{prefix}-A'))).toBe('invalid_template');
    expect(codeOf(() => parseTemplate('{seq}{seq:4}'))).toBe('invalid_template');
  });

  it('refuses unknown or malformed tokens', () => {
    for (const bad of [
      '{seq}{nope}',
      '{seqx}',
      '{seq:0}',
      '{seq:19}',
      '{seq:a}',
      '{fy}{seq}',
      '{fy:yyy}{seq}',
      '{prefix:2}{seq}',
      '{seq',
      'seq}',
      '{seq}$',
      '',
    ]) {
      expect(
        codeOf(() => parseTemplate(bad)),
        bad,
      ).toBe('invalid_template');
    }
  });

  it('reports a branch, company or fiscal year the caller did not supply', () => {
    expect(codeOf(() => render('{branch}{seq}', { branchCode: null }))).toBe('missing_context');
    expect(codeOf(() => render('{company}{seq}', { companyCode: undefined }))).toBe(
      'missing_context',
    );
    expect(codeOf(() => render('{fy:yy}{seq}', { fiscalYearEndYear: null }))).toBe(
      'missing_context',
    );
  });

  it('knows whether a template needs a fiscal year', () => {
    expect(parseTemplate('{prefix}{seq}').usesFiscalYear).toBe(false);
    expect(parseTemplate('{fy:yy}{seq}').usesFiscalYear).toBe(true);
  });
});
