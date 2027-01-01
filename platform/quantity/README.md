# platform/quantity

Quantities that carry their unit, the standard unit table, conversion, catch weight and quality readings, plus the database column builders that store them (technical plan D14, [ADR-0014](../../design/decisions/0014-quantity-and-money.md)).

| Import | What | Where it runs |
| --- | --- | --- |
| `@loomtiq/quantity` | Pure TypeScript on `@loomtiq/decimal` | Server, browser, React Native |
| `@loomtiq/quantity/columns` | Drizzle column builders for PostgreSQL | Server only |

## Quantities

```ts
import { quantity, addQuantity, convertQuantity, convertByFactor, convertByDirectedFactor, catchWeight, measurement } from '@loomtiq/quantity';

quantity('12.5', 'KGM');                                   // { value: '12.500000', unit: 'KGM' }
quantity('120', 'NAR');                                    // { value: '120', unit: 'NAR' }: pieces, 0 decimals
quantity('120.5', 'NAR');                                  // throws: NAR allows 0 decimal places
addQuantity(quantity('10', 'KGM'), quantity('2', 'NAR'));  // throws: cannot combine KGM with NAR

convertQuantity(quantity('1500', 'GRM'), 'KGM', 'half-up');          // 1.500000 KGM, fixed factor
convertByFactor(quantity('3', 'XBG'), 'KGM', '50', 'half-up');       // 150 KGM: this item's bag is 50 kg
convertByDirectedFactor(quantity('13.2', 'KGM'), { toUnit: 'LTR', factor: '1.32', direction: 'divide', decimals: 3, mode: 'half-up' }); // 10 LTR: this lot weighs 1.32 kg per litre
convertQuantity(quantity('10', 'NAR'), 'KGM', 'half-up');            // throws: needs the item's factor

catchWeight(quantity('120', 'NAR'), quantity('287.45', 'KGM'));      // count and weight, side by side
measurement('12.5', 'P1');                                           // a 12.500 percent reading
```

- **A quantity carries its unit.** Adding, subtracting or comparing different units throws, as money does for currencies.
- **Units** are UN/ECE Recommendation 20 codes, the codes e-invoicing uses. Packaging units use the Recommendation 21 codes with the `X` prefix (`XBG` bag, `XBX` box, `XCR` crate, `XPU` tray, `XSA` sack).
  - Each unit has a dimension, an exact factor to the dimension's base unit, and its decimal places.
  - `dimensionless` (`C62`, one) is for a reading on a scale with no unit of its own. It is not a share, so the table has no conversion from it to `P1` (percent, dimension `ratio`).
  - An unknown code throws. Add a row to `src/units.ts` to support another unit.
  - Pack sizes (a cone, a bag, a roll, a carton, a drum) are handling-unit types in packs, not units. The weight of one metre of one fabric belongs to the item and arrives later through the ERP connectors.
- **Kinds of conversion:**
  - `convertQuantity` stays within one dimension and uses the table's factors.
  - `convertByFactor` takes an item's own factor from the tenant's unit master in the reference module. It is refused where the table already fixes the relation.
  - `convertQuantity` and `convertByFactor` round once, to the target unit's decimals, and run on write, never on read.
  - `convertByDirectedFactor` multiplies or divides by a factor such as a lot's density and rounds once, to the caller's decimals (at most the target unit's). It refuses the same units and factors as `convertByFactor`. A result that rounds to zero is returned; the caller refuses it.
- **Catch weight** pairs a count unit with a mass unit. Neither is derived from the other, and they cannot have opposite signs.
- **Prices per unit** live in `@loomtiq/money` (`unitPrice`, `extendLine`), which checks that the price's unit matches the quantity's.

## Column builders

```ts
import { quantityColumns, catchWeightColumns, measuredValueColumn } from '@loomtiq/quantity/columns';

...quantityColumns('ordered'),    // ordered_qty, ordered_uom_id, ordered_base_qty
...catchWeightColumns('shipped'), // shipped_count, shipped_weight
```

| Builder | Column type |
| --- | --- |
| `quantityColumn`, `quantityColumns(prefix)` | `NUMERIC(20,6)`, plus a `uuid` unit id from the tenant's unit master and the base quantity in the item's main unit |
| `catchWeightColumns(prefix)` | two `NUMERIC(20,6)` columns |
| `measuredValueColumn` | `NUMERIC(12,3)` |

All numeric columns use `mode: 'string'`.

## Tests

```bash
pnpm exec nx test platform-quantity
```
