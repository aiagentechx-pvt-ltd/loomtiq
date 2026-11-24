import { describe, expect, it } from 'vitest';
import { cashRound, money, roundLines } from '../src';

describe('roundLines', () => {
  const lines = ['0.125', '0.125', '0.125', '0.125'];

  it('per line half-up rounds every line then sums', () => {
    const result = roundLines(lines, 'USD', { scope: 'line', mode: 'half-up' });
    expect(result.lines).toEqual(['0.13', '0.13', '0.13', '0.13']);
    expect(result.total).toBe('0.52');
    expect(result.exactTotal).toBe('0.500');
    expect(result.roundOff).toBe('0.020');
  });

  it('per line half-even rounds ties to even', () => {
    const result = roundLines(lines, 'USD', { scope: 'line', mode: 'half-even' });
    expect(result.lines).toEqual(['0.12', '0.12', '0.12', '0.12']);
    expect(result.total).toBe('0.48');
    expect(result.roundOff).toBe('-0.020');
  });

  it('per document rounds once at the end', () => {
    const result = roundLines(lines, 'USD', { scope: 'document', mode: 'half-up' });
    expect(result.lines).toEqual(['0.125', '0.125', '0.125', '0.125']);
    expect(result.total).toBe('0.50');
    expect(result.roundOff).toBe('0.000');
  });

  it('shows the difference between the two scopes', () => {
    const amounts = ['1.004', '1.004', '1.004'];
    const perLine = roundLines(amounts, 'USD', { scope: 'line', mode: 'half-up' });
    const perDocument = roundLines(amounts, 'USD', { scope: 'document', mode: 'half-up' });
    expect(perLine.total).toBe('3.00');
    expect(perDocument.total).toBe('3.01');
    expect(perLine.exactTotal).toBe(perDocument.exactTotal);
    expect(perLine.roundOff).toBe('-0.012');
    expect(perDocument.roundOff).toBe('-0.002');
  });

  it('uses the currency decimals for 0- and 3-decimal currencies', () => {
    const yen = roundLines(['10.5', '11.5'], 'JPY', { scope: 'line', mode: 'half-even' });
    expect(yen.lines).toEqual(['10', '12']);
    expect(yen.total).toBe('22');
    expect(yen.roundOff).toBe('0.0');
    const dinar = roundLines(['0.0005', '0.0005'], 'KWD', { scope: 'line', mode: 'half-up' });
    expect(dinar.total).toBe('0.002');
    expect(dinar.roundOff).toBe('0.0010');
  });

  it('returns zero round-off when lines already fit', () => {
    const result = roundLines(['1.10', '2.20'], 'USD', { scope: 'line', mode: 'half-up' });
    expect(result.total).toBe('3.30');
    expect(result.roundOff).toBe('0.00');
  });

  it('handles an empty list and rejects bad input', () => {
    expect(roundLines([], 'USD', { scope: 'line', mode: 'half-up' }).total).toBe('0.00');
    expect(() => roundLines(['1'], 'USD', { scope: 'x' as 'line', mode: 'half-up' })).toThrow(/scope/);
    expect(() => roundLines([1.5 as unknown as string], 'USD', { scope: 'line', mode: 'half-up' })).toThrow(TypeError);
    expect(() => roundLines(['1'], 'QQQ', { scope: 'line', mode: 'half-up' })).toThrow(/Unknown/);
  });
});

describe('cashRound', () => {
  it('rounds to 0.05', () => {
    expect(cashRound(money('1.02', 'USD'), '0.05', 'half-up').amount).toBe('1.00');
    expect(cashRound(money('1.03', 'USD'), '0.05', 'half-up').amount).toBe('1.05');
    expect(cashRound(money('1.025', 'KWD'), '0.05', 'half-up').amount).toBe('1.050');
  });

  it('breaks ties with the chosen mode', () => {
    expect(cashRound(money('1.50', 'USD'), '1.00', 'half-up').amount).toBe('2.00');
    expect(cashRound(money('1.50', 'USD'), '1.00', 'half-even').amount).toBe('2.00');
    expect(cashRound(money('2.50', 'USD'), '1.00', 'half-even').amount).toBe('2.00');
    expect(cashRound(money('2.50', 'USD'), '1.00', 'half-up').amount).toBe('3.00');
    expect(cashRound(money('-2.50', 'USD'), '1.00', 'half-up').amount).toBe('-3.00');
  });

  it('rounds whole units in a 0-decimal currency', () => {
    expect(cashRound(money('1234', 'JPY'), '10', 'half-up').amount).toBe('1230');
    expect(cashRound(money('1235', 'JPY'), '10', 'half-up').amount).toBe('1240');
    expect(cashRound(money('1235', 'JPY'), '10', 'half-even').amount).toBe('1240');
    expect(cashRound(money('1225', 'JPY'), '10', 'half-even').amount).toBe('1220');
  });

  it('rejects bad increments', () => {
    expect(() => cashRound(money('1.00', 'USD'), '0', 'half-up')).toThrow(/positive/);
    expect(() => cashRound(money('1.00', 'USD'), '-0.05', 'half-up')).toThrow(/positive/);
    expect(() => cashRound(money('1', 'JPY'), '0.5', 'half-up')).toThrow(/more decimals/);
  });
});
