import { canonicalParams, MissingCharacteristicsError } from '../domain';

describe('canonical parameters', () => {
  it('#943 TC4 gives the same text for the same parameters with keys in another order', () => {
    const first = { limit: '1.5', bands: [{ to: '2', from: '1' }], name: 'a' };
    const second = { name: 'a', bands: [{ from: '1', to: '2' }], limit: '1.5' };
    expect(canonicalParams(first)).toBe(canonicalParams(second));
    expect(canonicalParams(first)).toBe(
      '{"bands":[{"from":"1","to":"2"}],"limit":"1.5","name":"a"}',
    );
  });

  it('#943 TC4 accepts a whole number', () => {
    expect(canonicalParams({ count: 3 })).toBe('{"count":3}');
  });

  it('#943 TC4 refuses a decimal written as a JavaScript number and names its path', () => {
    expect(() => canonicalParams({ bands: [{ limit: 1.5 }] })).toThrow(/\$\.bands\[0\]\.limit/);
  });

  it('#943 TC4 names the characteristic codes a method is missing', () => {
    const refusal = new MissingCharacteristicsError('method_a', ['length', 'width']);
    expect(refusal.message).toContain('length, width');
    expect(refusal.characteristicCodes).toEqual(['length', 'width']);
  });
});
