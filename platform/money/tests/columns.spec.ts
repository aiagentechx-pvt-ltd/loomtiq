import { type AnyPgColumn, getTableConfig, pgTable, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  currencyCodeColumn,
  exchangeRateColumn,
  moneyAmountColumn,
  moneyColumns,
  transactionMoneyColumns,
  unitPriceColumn,
  unitPriceColumns,
} from '../src/columns';
import { AMOUNT_PRECISION, AMOUNT_SCALE, RATE_PRECISION, RATE_SCALE } from '../src';

function columnsOf(builders: Record<string, never> | object) {
  const table = pgTable('sample', { id: uuid('id').primaryKey(), ...builders });
  return getTableConfig(table).columns;
}

describe('column builders', () => {
  it('builds NUMERIC(20,4) amounts in string mode', () => {
    const col = moneyAmountColumn('amount');
    const built = columnsOf({ amount: col }).find((c) => c.name === 'amount');
    expect(built?.getSQLType()).toBe('numeric(20, 4)');
    expect(AMOUNT_PRECISION).toBe(20);
    expect(AMOUNT_SCALE).toBe(4);
  });

  it('builds the other numeric types', () => {
    const cols = columnsOf({
      rate: exchangeRateColumn('rate'),
      price: unitPriceColumn('price'),
      cur: currencyCodeColumn('cur'),
    });
    const types = Object.fromEntries(cols.map((c) => [c.name, c.getSQLType()]));
    expect(types).toMatchObject({
      rate: 'numeric(20, 10)',
      price: 'numeric(20, 6)',
      cur: 'char(3)',
    });
    expect(RATE_PRECISION).toBe(20);
    expect(RATE_SCALE).toBe(10);
  });

  it('builds an amount and currency pair with an upper-case check', () => {
    const { columns, currencyCheck } = moneyColumns('total');
    expect(Object.keys(columns)).toEqual(['totalAmount', 'totalCurrency']);
    const table = pgTable('invoice', { id: uuid('id').primaryKey(), ...columns }, (t) => [
      currencyCheck(t.totalCurrency, 'invoice'),
    ]);
    const config = getTableConfig(table);
    expect(config.columns.map((c) => c.name)).toEqual(['id', 'total_amount', 'total_currency']);
    expect(config.checks.map((c) => c.name)).toEqual(['invoice_total_currency_upper']);
  });

  it('builds transaction amount, currency, rate and base amount for a prefix', () => {
    const { columns, currencyCheck } = transactionMoneyColumns('lineTotal');
    expect(Object.keys(columns)).toEqual([
      'lineTotalAmount',
      'lineTotalCurrency',
      'lineTotalRate',
      'lineTotalBaseAmount',
    ]);
    const table = pgTable('line', { id: uuid('id').primaryKey(), ...columns }, (t) => [
      currencyCheck(t.lineTotalCurrency, 'line'),
    ]);
    const config = getTableConfig(table);
    const types = Object.fromEntries(config.columns.map((c) => [c.name, c.getSQLType()]));
    expect(types).toMatchObject({
      line_total_amount: 'numeric(20, 4)',
      line_total_currency: 'char(3)',
      line_total_rate: 'numeric(20, 10)',
      line_total_base_amount: 'numeric(20, 4)',
    });
    expect(config.columns.every((c) => c.notNull)).toBe(true);
  });

  it('builds a unit price with its currency and unit', () => {
    const { columns, currencyCheck } = unitPriceColumns('unit');
    expect(Object.keys(columns)).toEqual(['unitPrice', 'unitCurrency', 'unitUomId']);
    const table = pgTable('purchase_line', { id: uuid('id').primaryKey(), ...columns }, (t) => [
      currencyCheck(t.unitCurrency, 'purchase_line'),
    ]);
    const config = getTableConfig(table);
    const types = Object.fromEntries(config.columns.map((c) => [c.name, c.getSQLType()]));
    expect(types).toMatchObject({
      unit_price: 'numeric(20, 6)',
      unit_currency: 'char(3)',
      unit_uom_id: 'uuid',
    });
    expect(config.columns.slice(1).every((c) => c.notNull)).toBe(true);
    expect(config.checks.map((c) => c.name)).toEqual(['purchase_line_unit_currency_upper']);
  });

  it('rejects bad prefixes and table names', () => {
    expect(() => moneyColumns('Total')).toThrow(/lower camelCase/);
    expect(() => transactionMoneyColumns('a_b')).toThrow(/lower camelCase/);
    expect(() => unitPriceColumns('')).toThrow(/lower camelCase/);
    const { currencyCheck, columns } = moneyColumns('total');
    expect(() => currencyCheck(columns.totalCurrency as unknown as AnyPgColumn, 'Bad-Name')).toThrow(/Table name/);
  });
});
