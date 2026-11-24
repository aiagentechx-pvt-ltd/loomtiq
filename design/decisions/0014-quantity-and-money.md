# ADR-0014: Quantities carry their unit; decimal, quantity and money are separate packages

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026 |
| Amends | [Technical plan](../technical-plan.md) D14 (money, quantity, catch weight) and D36 (currency model) |

## Context

One package once held three concerns: exact decimal arithmetic, quantities with measured values and catch weight, and currency-aware money.

Money was safe: a `Money` value carries its currency, so adding two currencies throws. Quantities were not. A quantity was a bare decimal string, so code could add 10 pieces to 2.5 kilograms, or price a piece count with a per-kilogram price, and nothing would stop it. Few modules used quantities yet, so this was the cheapest time to fix it.

## Decision

1. **Three universal packages with one-way dependencies:**

   | Package | What it holds | Depends on |
   | --- | --- | --- |
   | `@loomtiq/decimal` | Exact decimal strings, rounding modes, NUMERIC checks, locale formatting. No currency, no unit | `decimal.js` |
   | `@loomtiq/quantity` | The unit table, `Quantity`, conversion, catch weight, readings. Server-only `/columns` | decimal |
   | `@loomtiq/money` | The currency table, `Money`, exchange rates, rounding policy, `UnitPrice`, line extension. Server-only `/columns` | decimal, quantity |

   Quantity never depends on money.
2. **A quantity carries its unit, as money carries its currency.** `Quantity` is `{ value, unit }`. Adding, subtracting or comparing quantities in different units throws. A unit's decimal places are enforced: a unit counted in whole pieces allows no decimals.
3. **Unit codes are UN/ECE Recommendation 20 codes**, the list e-invoicing uses. Packaging units use Recommendation 21 codes with the `X` prefix. An unknown code fails closed.
4. **Two kinds of conversion:**
   - **Within a dimension** (mass, count, volume, length, area, time) the unit table's exact factors apply: `convertQuantity`.
   - **Across dimensions, or for packaging** (a bag to kilograms, a carton to pieces) only an item's own factor applies: `convertByFactor`. That factor is tenant master data in the reference module and is never assumed. A factor is refused where a fixed relation exists, so a mistyped factor can't contradict the table.
   - Both convert on write, never on read (D14).
5. **The platform table and the tenant unit master are different things.** `platform/quantity` holds standard units and fixed factors only. Tenant units, local names and per-item conversions live in the reference module's unit master, and each maps to a standard code. The database keeps `<name>_uom_id` pointing at that master.
6. **Catch weight** is `{ count: Quantity, weight: Quantity }`. The count must be in a count unit and the weight in a mass unit. Neither is derived from the other.
7. **Unit prices carry their unit.** `UnitPrice` is `{ amount, currency, unit }` at NUMERIC(20,6). `extendLine(quantity, price)` throws when the units differ, so a per-kilogram price never meets a piece count. `unitPriceColumns(prefix)` stores the price, the currency and the unit id.
8. **Decimal strings, not integer minor units.** Currencies have 0, 2 or 3 decimals, exchange rates need 10, and quantities and unit prices need 6. One exact-decimal representation covers all of them. Integer minor units would cover money only and need a second scheme for everything else.

## Consequences

- Code that needs only decimal arithmetic (`platform/migration`, parts of `platform/schema`) imports `@loomtiq/decimal`, not `@loomtiq/money`.
- A quantity field in a schema document declares its scale. Carrying the unit through schema documents is follow-up work for the first stock screens.
- Adding a unit is a row in `platform/quantity/src/units.ts`, reviewed like a currency row.
- Inventory builds on these types ([ADR-0004](0004-inventory-core.md)).
