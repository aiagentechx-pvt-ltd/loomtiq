import { assertDecimalsUnchanged, assertDecisionDocument, prepareDecisionInput } from '../src';

describe('decision input guards', () => {
  it('rejects a JavaScript number anywhere in the input', () => {
    expect(() => prepareDecisionInput({ amount: 10.1 })).toThrow(/JavaScript number/);
    expect(() => prepareDecisionInput({ lines: [{ weight: 3 }] })).toThrow(/JavaScript number/);
  });

  it('requires amounts and quantities to be decimal strings', () => {
    expect(() => prepareDecisionInput({ amount: 'ten' })).toThrow(/decimal string/);
    expect(() => prepareDecisionInput({ line: { quantity: '1e3' } })).toThrow(/decimal string/);
    expect(() => prepareDecisionInput({ totalAmount: '1.5' })).not.toThrow();
  });

  it('keeps a non-float-safe amount character for character', () => {
    const amount = '9007199254740.9934';
    expect(prepareDecisionInput({ amount }).amount).toBe(amount);
  });

  it('fails when a table rewrites an amount string', () => {
    expect(() => assertDecimalsUnchanged({ amount: '0.1000' }, { amount: '0.1' })).toThrow(
      /instead of the exact input/,
    );
    expect(() => assertDecimalsUnchanged({ amount: '0.1000' }, { amount: '0.1000' })).not.toThrow();
  });

  it('rejects a function node and a decision node', () => {
    for (const type of ['functionNode', 'decisionNode']) {
      expect(() => assertDecisionDocument({ nodes: [{ id: 'a', type }] })).toThrow(/not allowed/);
    }
  });
});
