import { assertE164, computeBackoff, InvalidPhoneNumberError, isE164, normalizeE164, renderText, MissingVariableError } from '../src';

describe('E.164 validation', () => {
  it.each(['+14155550123', '+442071838750', '+919876543210', '+8801712345678', '+94771234567', '+1234567'])('accepts %s', (n) => {
    expect(isE164(n)).toBe(true);
  });

  it.each(['14155550123', '+0123456789', '+1', '+1234567890123456', '+1415 555 0123', '', '+12a4567890', '00442071838750'])(
    'rejects %j',
    (n) => {
      expect(isE164(n)).toBe(false);
    },
  );

  it('cleans punctuation only when a country code is present', () => {
    expect(normalizeE164(' +1 (415) 555-0123 ')).toBe('+14155550123');
    expect(normalizeE164('+44.20.7183.8750')).toBe('+442071838750');
    expect(normalizeE164('(415) 555-0123')).toBeNull();
    expect(normalizeE164('0415555012')).toBeNull();
  });

  it('assertE164 throws a typed error', () => {
    expect(assertE164('+1 415 555 0123')).toBe('+14155550123');
    expect(() => assertE164('555-0123')).toThrow(InvalidPhoneNumberError);
  });
});

describe('template substitution', () => {
  it('replaces placeholders with whitespace tolerance', () => {
    expect(renderText('Hi {{ name }}, {{n}} items', { name: 'Sam', n: 3 })).toBe('Hi Sam, 3 items');
  });

  it('throws for a missing variable', () => {
    expect(() => renderText('{{x}}', {})).toThrow(MissingVariableError);
  });

  it('does not expand placeholders inside substituted values', () => {
    expect(renderText('{{a}}', { a: '{{b}}', b: 'secret' })).toBe('{{b}}');
  });
});

describe('backoff', () => {
  const policy = { maxAttempts: 5, baseDelayMs: 100, maxDelayMs: 1000 };
  it('doubles up to the maximum', () => {
    expect([1, 2, 3, 4, 5].map((a) => computeBackoff(a, policy, undefined, () => 0))).toEqual([100, 200, 400, 800, 1000]);
  });
  it('adds at most 25% jitter and caps at the maximum', () => {
    expect(computeBackoff(1, policy, undefined, () => 1)).toBe(125);
    expect(computeBackoff(5, policy, 99_999, () => 0)).toBe(1000);
  });
});
