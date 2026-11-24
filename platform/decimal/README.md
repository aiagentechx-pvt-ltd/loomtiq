# platform/decimal

Exact decimal arithmetic on strings (technical plan D14, [ADR-0014](../../design/decisions/0014-quantity-and-money.md)). It knows nothing about currencies or units: `@loomtiq/money` and `@loomtiq/quantity` build on it.

| Import | What | Where it runs |
| --- | --- | --- |
| `@loomtiq/decimal` | Pure TypeScript on `decimal.js` | Server, browser, React Native |

```ts
import { parseDecimal, roundDecimal, fixedDecimal, addDecimal, compareDecimal, formatDecimal } from '@loomtiq/decimal';

addDecimal('0.1', '0.2');                  // '0.3'
roundDecimal('1.005', 2, 'half-up');       // '1.01'
roundDecimal('1.005', 2, 'half-even');     // '1.00'
fixedDecimal('12.5', 20, 4, 'Amount');     // '12.5000', or throws past NUMERIC(20,4)
formatDecimal('1234567.125', 'en-IN', 3);  // '12,34,567.125'
parseDecimal(0.1 as never);                // throws: JavaScript numbers are not accepted
```

- Values are base-10 strings. Numbers, exponents, blanks and padded zeros are rejected.
- Rounding is always an explicit `'half-up'` or `'half-even'`.
- The package uses its own `decimal.js` constructor with 80 significant digits, so Decimal's global settings are never touched.

## Tests

```bash
pnpm exec nx test platform-decimal
```
