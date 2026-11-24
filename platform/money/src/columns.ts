import { sql } from 'drizzle-orm';
import { type AnyPgColumn, char, check, numeric, uuid } from 'drizzle-orm/pg-core';
import { AMOUNT_PRECISION, AMOUNT_SCALE, RATE_PRECISION, RATE_SCALE } from './money';
import { UNIT_PRICE_PRECISION, UNIT_PRICE_SCALE } from './unit-price';

/**
 * Drizzle column builders for money, exchange rates and unit prices
 * (technical plan D14 and D36). Server only. Quantity columns are in
 * `@loomtiq/quantity/columns`.
 *
 * Every numeric column is in string mode, so values come back as exact decimal
 * strings. Never use `mode: 'number'` or a float column. Pass the strings to
 * `@loomtiq/money` for arithmetic.
 */
export const CURRENCY_CODE_LENGTH = 3;

/** NUMERIC(20,4). Pair with {@link currencyCodeColumn}. */
export function moneyAmountColumn(name: string) {
  return numeric(name, { precision: AMOUNT_PRECISION, scale: AMOUNT_SCALE, mode: 'string' });
}

/** CHAR(3) ISO 4217 code. Pair with every money amount. */
export function currencyCodeColumn(name: string) {
  return char(name, { length: CURRENCY_CODE_LENGTH });
}

/** NUMERIC(20,10) exchange rate. */
export function exchangeRateColumn(name: string) {
  return numeric(name, { precision: RATE_PRECISION, scale: RATE_SCALE, mode: 'string' });
}

/** NUMERIC(20,6) price per unit. Pair with a currency and a unit. */
export function unitPriceColumn(name: string) {
  return numeric(name, { precision: UNIT_PRICE_PRECISION, scale: UNIT_PRICE_SCALE, mode: 'string' });
}

type AmountColumn = ReturnType<typeof moneyAmountColumn>;
type CurrencyColumn = ReturnType<typeof currencyCodeColumn>;
type RateColumn = ReturnType<typeof exchangeRateColumn>;

function snakeCase(prefix: string, helper: string): string {
  if (!/^[a-z][A-Za-z0-9]*$/.test(prefix)) {
    throw new Error(
      `${helper} prefix must be a lower camelCase identifier such as "txn" or "lineTotal", received "${prefix}".`,
    );
  }
  return prefix.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function assertTableName(tableName: string): void {
  if (!/^[a-z][a-z0-9_]*$/.test(tableName)) {
    throw new Error(`Table name "${tableName}" cannot be used in a check constraint name.`);
  }
}

/** CHECK that a currency column holds three upper-case ASCII letters. CHAR(3) alone does not. */
export function currencyCodeCheck(column: AnyPgColumn, constraintName: string) {
  return check(constraintName, sql`${column} ~ '^[A-Z]{3}$'`);
}

export type MoneyColumnPair<P extends string> = { [K in `${P}Amount`]: AmountColumn } & {
  [K in `${P}Currency`]: CurrencyColumn;
};

/**
 * An amount with its currency beside it, both NOT NULL. `prefix` `total`
 * yields `totalAmount` and `totalCurrency` (`total_amount`, `total_currency`).
 * Call `currencyCheck(table.totalCurrency, 'invoice')` in the table callback.
 */
export function moneyColumns<P extends string>(prefix: P) {
  const snake = snakeCase(prefix, 'moneyColumns');
  const columns = {
    [`${prefix}Amount`]: moneyAmountColumn(`${snake}_amount`).notNull(),
    [`${prefix}Currency`]: currencyCodeColumn(`${snake}_currency`).notNull(),
  } as MoneyColumnPair<P>;
  return {
    columns,
    currencyCheck: (column: AnyPgColumn, tableName: string) => {
      assertTableName(tableName);
      return currencyCodeCheck(column, `${tableName}_${snake}_currency_upper`);
    },
  };
}

export type TransactionMoneyColumns<P extends string> = MoneyColumnPair<P> & {
  [K in `${P}Rate`]: RateColumn;
} & {
  [K in `${P}BaseAmount`]: AmountColumn;
};

/**
 * The four columns every posted amount stores (technical plan D36): the
 * transaction amount and currency, the exchange rate, and the company base
 * amount. `prefix` `total` yields `totalAmount`, `totalCurrency`, `totalRate`
 * and `totalBaseAmount`. The base currency is the company's, so it is not
 * repeated on the row.
 */
export function transactionMoneyColumns<P extends string>(prefix: P) {
  const snake = snakeCase(prefix, 'transactionMoneyColumns');
  const columns = {
    [`${prefix}Amount`]: moneyAmountColumn(`${snake}_amount`).notNull(),
    [`${prefix}Currency`]: currencyCodeColumn(`${snake}_currency`).notNull(),
    [`${prefix}Rate`]: exchangeRateColumn(`${snake}_rate`).notNull(),
    [`${prefix}BaseAmount`]: moneyAmountColumn(`${snake}_base_amount`).notNull(),
  } as TransactionMoneyColumns<P>;
  return {
    columns,
    currencyCheck: (column: AnyPgColumn, tableName: string) => {
      assertTableName(tableName);
      return currencyCodeCheck(column, `${tableName}_${snake}_currency_upper`);
    },
  };
}

export type UnitPriceColumns<P extends string> = { [K in `${P}Price`]: ReturnType<typeof unitPriceColumn> } & {
  [K in `${P}Currency`]: CurrencyColumn;
} & { [K in `${P}UomId`]: ReturnType<typeof uuid> };

/**
 * A price per unit with its currency and the unit's id in the tenant's unit
 * master, all NOT NULL. `prefix` `unit` yields `unitPrice`, `unitCurrency` and
 * `unitUomId` (`unit_price`, `unit_currency`, `unit_uom_id`). Call
 * `currencyCheck(table.unitCurrency, 'purchase_line')` in the table callback.
 */
export function unitPriceColumns<P extends string>(prefix: P) {
  const snake = snakeCase(prefix, 'unitPriceColumns');
  const columns = {
    [`${prefix}Price`]: unitPriceColumn(`${snake}_price`).notNull(),
    [`${prefix}Currency`]: currencyCodeColumn(`${snake}_currency`).notNull(),
    [`${prefix}UomId`]: uuid(`${snake}_uom_id`).notNull(),
  } as UnitPriceColumns<P>;
  return {
    columns,
    currencyCheck: (column: AnyPgColumn, tableName: string) => {
      assertTableName(tableName);
      return currencyCodeCheck(column, `${tableName}_${snake}_currency_upper`);
    },
  };
}
