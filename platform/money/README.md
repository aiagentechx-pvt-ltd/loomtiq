# platform/money

Exact money and currency helpers, prices per unit, and the database column builders that store them (technical plan D14 and D36, [ADR-0014](../../design/decisions/0014-quantity-and-money.md)).

Decimal arithmetic is in `@loomtiq/decimal`. Quantities and units are in `@loomtiq/quantity`. Money depends on both; neither depends on money.

Two public entries:

| Import | What | Where it runs |
| --- | --- | --- |
| `@loomtiq/money` | Pure TypeScript on `@loomtiq/decimal` | Server, browser, React Native |
| `@loomtiq/money/columns` | Drizzle column builders for PostgreSQL | Server only |

Amounts and rates are decimal strings everywhere. JavaScript numbers are rejected at the type level (parameters are `string`) and at runtime. Rounding is always an explicit `'half-up'` or `'half-even'` argument.

## Helpers

```ts
import {
  money, addMoney, multiplyMoney, convertMoney, allocateMoney, splitMoney,
  roundLines, cashRound, formatMoney, unitPrice, extendLine, exactLineAmount,
} from '@loomtiq/money';
import { quantity } from '@loomtiq/quantity';

const price = money('1234567.50', 'BDT');           // { amount: '1234567.50', currency: 'BDT' }
money('1.5', 'JPY');                                // throws: JPY allows 0 decimal places
money('1.00', 'XXX');                               // throws: unknown currency (fails closed)

multiplyMoney(price, '0.18', 'half-up');            // tax, rounded once to the currency decimals
convertMoney(money('2.00', 'USD'), '83.2', 'INR', 'half-up'); // rate up to 10 decimals, rounded once
splitMoney(money('100.00', 'USD'), 3);              // 33.34, 33.33, 33.33 (no minor unit lost)
allocateMoney(money('10.00', 'USD'), ['1', '2']);   // by ratio, largest remainder method
cashRound(money('1.03', 'USD'), '0.05', 'half-up'); // 1.05

formatMoney(price, tenantLocale);                   // grouping and symbol follow the locale the caller passes

roundLines(['0.125', '0.125'], 'USD', { scope: 'line', mode: 'half-up' });
// { lines: ['0.13','0.13'], total: '0.26', exactTotal: '0.250', roundOff: '0.010' }

const live = unitPrice('112.50', 'LKR', 'KGM');     // a price per kilogram
extendLine(quantity('287.45', 'KGM'), live, 'half-up');   // { amount: '32338.13', currency: 'LKR' }
extendLine(quantity('120', 'NAR'), live, 'half-up');      // throws: the price is per KGM, not per piece
exactLineAmount(quantity('287.45', 'KGM'), live);         // '32338.125', for per-document rounding
```

- **Currency table.** `CURRENCIES`, `currencyInfo` and `currencyDecimals` hold ISO 4217 codes with 0, 2 or 3 decimal places. Add a row to `src/currency.ts` to support another code.
- **Money.** `Money` is `{ amount, currency }`. The amount string is kept at the currency's decimal places. Trailing zeros from the database (`'100.0000'` for JPY) are accepted. `toStorageAmount` pads to the `NUMERIC(20,4)` scale.
- **Unit price.** `UnitPrice` is `{ amount, currency, unit }` with up to 6 decimals. `extendLine` prices a quantity only in the unit the price is per; convert the quantity first with `@loomtiq/quantity`.
- **Rounding policy.** `RoundingPolicy` is `{ scope: 'line' | 'document', mode }`. `roundLines` returns the policy total, the exact total and the round-off difference to post.

## Column builders

```ts
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { transactionMoneyColumns, unitPriceColumns } from '@loomtiq/money/columns';
import { quantityColumns } from '@loomtiq/quantity/columns';

const total = transactionMoneyColumns('total');
const price = unitPriceColumns('unit');

export const salesLine = pgTable(
  'sales_line',
  {
    id: uuid('id').primaryKey(),
    ...quantityColumns('ordered'),    // ordered_qty, ordered_uom_id, ordered_base_qty
    ...price.columns,                 // unit_price, unit_currency, unit_uom_id
    ...total.columns,                 // total_amount, total_currency, total_rate, total_base_amount
  },
  (t) => [total.currencyCheck(t.totalCurrency, 'sales_line'), price.currencyCheck(t.unitCurrency, 'sales_line')],
);
```

| Builder | Column type |
| --- | --- |
| `moneyAmountColumn`, `moneyColumns(prefix)` | `NUMERIC(20,4)` string mode, with `CHAR(3)` currency and an upper-case check |
| `exchangeRateColumn` | `NUMERIC(20,10)` |
| `transactionMoneyColumns(prefix)` | amount, currency, rate, base amount |
| `unitPriceColumn`, `unitPriceColumns(prefix)` | `NUMERIC(20,6)` price, `CHAR(3)` currency and a `uuid` unit id |

Quantity, catch-weight and reading columns are in `@loomtiq/quantity/columns`. All numeric columns use `mode: 'string'`. Never use `mode: 'number'` or a float column for money.

## Tests

```bash
pnpm exec nx run platform-money:test --output-style=static
```

`nx run platform-money:build` emits `dist/index.js` and `dist/columns.js` with declarations.
