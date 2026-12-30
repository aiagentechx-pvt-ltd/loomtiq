# Apparel pack changelog

Semver, see [ADR-0024](../../../design/decisions/0024-pack-format-and-loading.md): renaming or removing a key, or changing what a rule matches, is a major version; adding is a minor one.

## 0.18.0

- Quality: new topic `scorecard`, how a supplier is scored out of 100. Lots passed at their first decision weigh 50, the average points per area 30 (0 earns all, 20, the limit of a lot, nothing), and lots not rejected 20. Grades: A from 85, B from 70, C from 60, D below. A change of 3 points or more is a trend. They are examples until the client confirms them. A minor version: only new keys.

## 0.17.0

- Quality: the 4-point standard names the average points per area as its headline measure (`headlineMeasureCode`), the figure suppliers are compared by. A minor version: only a new key.

## 0.16.0

- Gate: new topic `stop-reasons`. Five reasons to hold a vehicle or turn it away: papers missing, seal broken, not expected, outside receiving hours, other. "Other" needs a note. A minor version: only new keys.

## 0.15.0

- Receiving: three reasons to close what is still expected on a delivery: the supplier will not deliver the rest, the buyer cancelled the rest, delivered another way (`purchasing/rest-closure.json`). They are examples until the client confirms them. A minor version: only new keys.

## 0.14.0

- Inventory: a place counts as nearly full when 85 percent of its capacity is in use. The share is the example of the approved screen design, for the client to confirm.

## 0.13.0

- Inventory: five reasons to put stock on hold: damage suspected, wrong item suspected, a question about the label, a question to the supplier, to be counted again. They are examples for the client to confirm.

## 0.12.0

- Receiving: four reasons to flag one package of a goods receipt: damaged, wet, no label, open or torn. They are examples until the client confirms them. A minor version: only new keys.

## 0.11.0

- Inventory: new topic `stock-health`. Six age bands (up to 30, 60, 90, 180 and 360 days, and over 360), stock counts as old after 180 days, and as idle after 90, 180 or 360 days without a movement, 90 first. The bands, the 180 and the 90 days are from the approved screen design; all are examples until the client confirms them.

## 0.10.0

- Quality: new 4-point limits per 100 square yards in `four_point_woven`, now version 2. A roll passes up to 28 (was 15), is within tolerance up to 40 (was 20) and fails above that. The lot average limit is 20 (was 16). It is below the roll limit, so a lot can fail although each of its rolls passes. These are general trade levels: the buyers' own limits are to be confirmed before go-live. An inspection already started keeps the limits it was started with. A minor version: only the values of the limits change, no key is renamed or removed, and no matching rule (such as a stock-state rule) changes.

## 0.9.0

- Labelling: layouts for five label kinds (roll face, carton face and pallet at 100 x 150 mm, core end and bin at 100 x 50 mm; sizes are assumptions until the label stock is known) and four reasons to print a label again: label missing, label damaged, label unreadable, wrong label.

## 0.8.0

- Inventory: place zones `general` (takes available) and `quarantine` (takes quality hold, blocked and damaged).

## 0.7.0

- Quality: the 4-point inspection defaults. Severity classes of 1 to 4 points, five zones across the width, seven defects (a hole is always 4 points), and the default standard `four_point_woven` for rolls. Band edges (A up to 15, B up to 20) and the lot limit 16 are placeholders from the approved screen design, for the QA head to confirm.

## 0.6.0

- Tracking: yarn lot attributes (yarn count) and package attributes (cone type, cones per package, weight per cone) on cartons and cones; rolls keep fabric package attributes only.

## 0.5.0

- Inventory: a stock count may hold at most 5,000 lines.

## 0.4.0

- Purchasing: a package's measured gross weight may differ from the declared one by 2% over or 2% under. Beyond that a clerk gives one of five reasons: moisture, packing material differs, length differs, supplier declared it wrongly, damaged package.

## 0.3.0

- Allocation: the default policy `apparel_default` allocates oldest stock first. Shade-consistent allocation comes once lots exist.
- Stock states: stock on a production location shows as Issued to production instead of Available.

## 0.2.0

- Tracking: lot attributes (shade, width, weight per area, shrinkage), roll package attributes (actual length, actual width, shade band) and handling-unit types (roll, cone, bale, bundle, carton, bag, drum, pallet).

## 0.1.1

- Stock states: a hold or a rejection in a receiving location now shows QC pending, QC hold or Rejected; only available stock there reads Received.

## 0.1.0

- Stock states: received, QC pending, QC hold, rejected, quarantine, available.
