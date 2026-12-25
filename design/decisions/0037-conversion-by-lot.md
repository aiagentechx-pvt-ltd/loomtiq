# ADR-0037: Conversion by lot: one lot's measured value converts between two units

|           |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Status    | **Accepted by the owner and the CTO office, 25 Dec 2026**: D1 to D6 as written, and the default for every question in "Decisions on open questions"                                                                                                                                                                                                                                                                                                                                        |
| Builds on | [ADR-0014](0014-quantity-and-money.md) (exact quantities, conversion on write), [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) §4 (measured values win, history is kept), [ADR-0027](0027-item-master-in-master-data.md) decision 2 (the tracking policy is inventory data), [ADR-0028](0028-inventory-tracking-m2.md) (lots and attributes), [inventory design §6.4](../inventory-design.md#64-quantities-and-units), [paints edition plan](../paints-edition-plan.md) §7 |
| Changes   | Builds tier 3 of design §6.4, for lots only. This is the first part of gap G9 in the [product scope](../inventory-product-scope.md)                                                                                                                                                                                                                                                                                                                                                        |
| Unblocks  | The ADR-0037 tasks of lane U in the paints edition plan                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Context

Some goods are bought or used in one unit and stocked in another, and the link between the two differs from lot to lot. One delivery weighs 1.32 kg per litre and the next 1.29. A fixed factor on the item would be wrong for both. What the code does today, checked in the repository:

- **A movement line already keeps the conversion it used.** `movement_line` holds the quantity as entered (`quantity_value`, `quantity_unit`), `base_quantity`, `conversion_tier` and `conversion_factor` (`core/inventory/infra/movement-schema.ts`). `conversion_factor` means base units in one entered unit and keeps 12 decimals.
- **Three tiers are allowed:** `same`, `standard` and `item`. The lot tier of design §6.4 is missing from the check on that column.
- **The `item` tier is not reached either.** `baseQuantityOf` passes no conversions, which is gap G17.
- **An attribute definition can be flagged `isConversionFactor`** (`core/inventory/domain/tracking-pack.ts`). Nothing reads the flag.
- **Conversion only multiplies**, and it rounds to the unit's decimals, not the item's (`convertByFactor` in `platform/quantity`). It refuses two units that have a fixed relation, so a typed factor can never contradict the unit table.
- **The tracking policy is one row per item.** No pack topic holds policy templates.
- **Lot attribute values are only added, never changed.** The read already takes the measured value first and otherwise the newest.
- A connected branch refuses a quantity with more decimals than its ERP allows, and never rounds it ([ADR-0012](0012-integration-framework.md)).

The first paints release does not need this. Production there reads the lot's factor for its own expected figure and posts in base units.

## Decision

### D1. An item's tracking policy may name one lot conversion

- The policy gains three nullable fields, set together or not at all: **the other unit**, **the lot attribute** that holds the factor, and **the direction**.
- The direction is one of two: the value is base units per one other unit (multiply), or other units per one base unit (divide).
- **The attribute's definition names the pair its value links:** so many of one unit per one of another. The save refuses a policy that does not match that pair exactly. A value in grams per litre can then never be used as kilograms per litre.
- The save also refuses an item that is not tracked by lot, an attribute that is not a decimal flagged `isConversionFactor`, and two units with a fixed relation.
- Changing the policy later affects new lines only.

### D2. The line keeps what was entered and the value that was used

- The entered quantity and unit stay as typed. **The balance stays in the base unit**, so stock always sums.
- `conversion_tier` accepts one more value, `lot`.
- The line gains two nullable columns: the attribute value it used, and the direction. That value is a row that never changes, so the pair explains the line for good.
- `conversion_factor` still holds base units per entered unit, to 12 decimals. When the direction divides, that figure is a rounded reciprocal, kept for reports. The value and the direction are what count.

### D3. A line needs a lot, and the lot needs a value

- The tier applies when a line's unit is the policy's other unit and the line names a lot, or a stock key that has one.
- **A line in the other unit with no lot is refused** with `unit_not_convertible`, the code that exists today, naming the item and the unit. A material request names no lot, so it stays in the base unit or in a unit with a fixed relation.
- **A measured value wins over the supplier's** (ADR-0011 §4). Among several of one source the newest is used.
- **No value, no movement.** The line is refused with `lot_conversion_factor_missing`, naming the lot and the attribute. The item's fixed factor (the `item` tier) is never used in its place, because nobody would see that it was a guess.
- An inventory receipt may state the lot's value in the same command. It is saved first, as a new row with its source, and the line then picks its value by the rule above. A supplier's value stated for a lot that already has a measured one is kept but not used. A goods receipt cannot yet: it passes no lot to inventory, which ADR-0038 lists as a change to make.

### D4. A later value never changes a posted line

A new measurement is a new row. Lines already posted keep their value and their base quantity. A reversal copies the stored figures and does not convert again. If the first value was wrong, stock is put right by a count or an adjustment with a reason, which everyone can see.

### D5. The result is rounded once, by the item's own rule

- The exact stored value is multiplied or divided once. Only the result is rounded, to the item's base decimals, or the unit's where the unit allows fewer, with the item's rounding rule.
- Tiers `same` and `standard` keep the rounding they have today.
- A quantity that rounds to zero is refused with `lot_conversion_rounds_to_zero`, naming the entered quantity.
- In a branch connected to an ERP, a result with more decimals than the ERP allows is refused, as today. It is never rounded a second time.

### D6. Lots only

A handling unit's own value, such as a roll's measured length, does not convert. A roll's length and weight are both real quantities, and that is G9's second part.

## Decisions on open questions

These are the recorded defaults. The owner and the CTO office accept or change them with this ADR.

| #   | Question                                                    | Default                                                                                                                                                          |
| --- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | No value on the lot: refuse, or use the item's fixed factor | Refuse (D3)                                                                                                                                                      |
| Q2  | More than one other unit per item                           | One. A second needs a second attribute and a real case                                                                                                           |
| Q3  | Rounding decimals for this tier                             | The item's (D5). The other tiers do not change here                                                                                                              |
| Q4  | An assay or a glaze percentage                              | Not a conversion (see "What a percentage is not")                                                                                                                |
| Q5  | Units for the values                                        | Density needs #143's units. Pieces per kilogram, weight per metre and activity units are in neither the unit table nor #143, so each waits for its own unit task |

## Consequences

- **`core/inventory` schema:** two nullable columns on `movement_line`, three on `tracking_policy`, and one more value in the tier check. The check is added without a scan and validated after, so no row is rewritten. It waits its turn in inventory's migration order.
- **Pack topic:** a definition flagged `isConversionFactor` in `inventory/attribute-definitions` must also name its unit pair. No pack sets the flag today, so nothing breaks. There is no policy-template topic; if one is added later it carries the same three fields.
- **`platform/quantity`:** one new function that multiplies or divides by a factor and rounds once to the caller's decimals. `convertByFactor` stays as it is for the `item` tier.
- **Reversal:** `post-reversal.ts` keeps its own list of the three tiers and would fail on a fourth. It learns `lot` and copies the two new columns.
- **Contracts:** the tracking-policy command and the movement read gain optional fields. The stock-moved event keeps its shape: it carries the entered and the base quantity, and neither a tier nor a factor.
- **Refusals:** two new codes, `lot_conversion_factor_missing` and `lot_conversion_rounds_to_zero`, each with catalogue messages on web and mobile.
- **No balance changes**, and no item behaves differently until its policy names a conversion. Apparel names none.
- **Risk:** a wrong measured value makes wrong base quantities until someone measures again, and D4 does not repair the past. The movement read shows the value used, so the lines can be found.

### What a percentage is not

An assay of 98% and a glaze of 10% each link a weight to a weight: kilograms of material to kilograms of active, gross to net. Kilogram to kilogram already has a fixed relation, and a second one would let one line mean two things. So:

- **Strength per weight fits.** An ingredient stocked in kilograms and used in activity units converts by its lot's strength, once the unit table has such a unit.
- **An assay-corrected weight does not fit.** The recipe asks for more material when the assay is low. That changes the quantity asked for, not its unit, and belongs to a production decision.
- **A glazed net weight does not fit.** It is a second real quantity (G9 part 2).

### Tested against the industries

| Industry                        | What the decisions give                                                                                                                                    | What stays open                                                                                               |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Paints                          | D1 to D5: a solvent bought by the litre and stocked by the kilogram, by the lot's density. D6: nothing lost                                                | Tinting by volume, later                                                                                      |
| Pharma                          | D1 to D5: strength in activity units per kilogram. D3's refusal is wanted: no result, no use. D6: nothing lost                                             | A unit for activity, in neither the unit table nor #143. Dispensing by assay-corrected weight. Lot hold (G14) |
| Aqua processing                 | D1, D2, D5: kilograms from pieces by the lot's count per kilogram, dividing. D3, D4: a recount changes only new lines. D6: a carton's own weight stays out | A unit for pieces per kilogram, not in #143. The result is an estimate. Glaze and catch weight are G9 part 2  |
| Brewing                         | D1 to D5: litres and kilograms by the lot's gravity. D6: nothing lost                                                                                      | A tank that blends lots (G8) has no single value                                                              |
| Fabric mills                    | D1 to D5: kilograms from metres by the lot's weight per metre, as an estimate. D6: a roll's own length is left out                                         | A unit for weight per metre, not in #143. Length and weight both real (G9 part 2)                             |
| Food                            | D1 to D5: oils and syrups by density. D6: nothing lost                                                                                                     | Catch weight (G9 part 2)                                                                                      |
| E-commerce and a pharmacy chain | Not needed: D1's fields stay empty, so D2 to D6 never run                                                                                                  | A case to pieces is a fixed item factor (G17)                                                                 |

### Not in this change

- **G9 part 2:** the second real quantity, for a carton that is counted and weighed or a roll with a length and a weight.
- **G17:** pack tiers, and the item's own fixed factors.
- **G14:** holding a whole lot.
- Conversion by a handling unit's value.
- Assay correction and glaze.

## Alternatives considered

| Option                               | Why not                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Add the second quantity column now   | It is G9's second part: it changes the balance and every posting. Conversion by lot needs neither |
| Store the density on the item        | It differs from lot to lot. The error would grow with every delivery                              |
| Convert when reading                 | ADR-0014 converts on write. A read would change past figures whenever a lot is measured again     |
| Store only a multiplying factor      | One divided by 1.32 does not end. The stored factor could not give back the posted quantity       |
| Fall back to the item's fixed factor | Stock would look exact and be a guess (D3)                                                        |
