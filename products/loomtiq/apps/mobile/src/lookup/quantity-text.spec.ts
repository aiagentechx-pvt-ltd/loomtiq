import { quantityText } from './quantity-text';

it('#988 TC1 a metre quantity reads in the unit symbol with its trailing zeros dropped', () => {
  expect(quantityText({ value: '90.800000', unit: 'MTR' })).toBe('90.8 m');
});

it('#988 TC1 a piece quantity reads in pieces and a whole number loses its point', () => {
  expect(quantityText({ value: '600.000000', unit: 'H87' })).toBe('600 pcs');
});

it('#988 TC1 a whole number with no point keeps its zeros', () => {
  expect(quantityText({ value: '100', unit: 'KGM' })).toBe('100 kg');
});

it('#988 TC1 a unit the catalogue does not list shows its code', () => {
  expect(quantityText({ value: '2.500000', unit: 'ROLL' })).toBe('2.5 ROLL');
});

it('#1980 a reading shows its symbol, and one without a unit the number alone', () => {
  expect(quantityText({ value: '95.000000', unit: 'C7' })).toBe('95 cP');
  expect(quantityText({ value: '7.500000', unit: 'C62' })).toBe('7.5');
});
