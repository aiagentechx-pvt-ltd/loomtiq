# Paints pack changelog

Semver, see [ADR-0024](../../../design/decisions/0024-pack-format-and-loading.md): renaming or removing a key, or changing what a rule matches, is a major version; adding is a minor one.

## 0.11.0

- Quality: new topic `scorecard`, how a supplier is scored out of 100. Lots passed at their first decision weigh 50, the average number of failed units of a lot 30 (0 earns all, 1 nothing), and lots not rejected 20. Grades: A from 85, B from 70, C from 60, D below. A change of 3 points or more is a trend. They are examples until the client confirms them. A minor version: only new keys.

## 0.10.0

- Quality: the standard names the units that failed as its headline measure (`headlineMeasureCode`), the figure suppliers are compared by. A minor version: only a new key.

## 0.9.0

- Gate: new topic `stop-reasons`. Five reasons to hold a vehicle or turn it away: papers missing, seal broken, not expected, outside receiving hours, other. "Other" needs a note. The same five as the apparel pack, because a stop is about the vehicle. A minor version: only new keys.

## 0.8.0

A minor version: only new keys.

- Receiving: three reasons to close what is still expected on a delivery: the supplier will not deliver the rest, the buyer cancelled the rest, delivered another way (`purchasing/rest-closure.json`). They are examples until the client confirms them.

## 0.7.0

A minor version: only new keys.

- Tracking: six measured lot attributes: density in kilograms per litre, viscosity in millipascal seconds, colour difference, gloss, fineness of grind in micrometres and VOC in grams per litre.
- Quality: the inspection standard `decorative_batch`, one sample for each batch. It judges seven properties and writes each figure to the lot: viscosity (a rotational viscometer, not the Krebs units of ASTM D562), density (ISO 2811), colour difference (ASTM D2244), gloss (ASTM D523), fineness of grind (ASTM D1210), solids (ISO 3251) and VOC (ISO 11890). **The limits are invented demo values, not a client's.** Change them in this pack before a client uses it: a tenant cannot set them yet.
- Production: three reasons for a line beyond the recipe: adjustment after a failed test, rework, shortfall. They are examples until a client confirms them.

## 0.6.0

- Inventory: a place counts as nearly full when 85 percent of its capacity is in use. The share is the example of the approved screen design, for the client to confirm.

## 0.5.0

- Inventory: five reasons to put stock on hold: the container is damaged, the container leaks, a question about the label, stored too warm or too cold, a question to the supplier. They are examples for the client to confirm.

## 0.4.0

- Receiving: four reasons to flag one package of a goods receipt: damaged, leaking, no label, dented. They are examples until the client confirms them. A minor version: only new keys.

## 0.3.0

- Inventory: new topic `stock-health`. Five age bands (up to 30, 90, 180 and 365 days, and over 365), stock counts as old after 180 days, and as idle after 90, 180 or 365 days without a movement, 90 first. All are examples until the client confirms them.

## 0.2.0

- Allocation: `paints_default` is version 2. It allocates the stock that expires first, then the oldest (ADR-0038 D5). Reservations made under version 1 keep it. A minor version: only the order of one policy changes, no key is renamed or removed, and no matching rule changes.

## 0.1.0

First release. The host does not load this pack until editions by configuration (ADR-0035) is built.

- Tracking: handling-unit types (can, pail, drum, IBC, bag, carton, pallet). An IBC stands on its own base, so a pallet does not carry one. Two lot attributes: solids in percent and flow cup time in seconds (viscosity read in a flow cup). Density, viscosity in millipascal seconds, colour difference, gloss, fineness of grind and VOC wait for their units (#143).
- Stock states: received, awaiting QC, QC hold, rejected, quarantine, issued to production, available.
- Place zones: `general` (takes available) and `quarantine` (takes quality hold, blocked and damaged).
- Allocation: the default policy `paints_default` allocates oldest stock first.
- Quality: seven defects in three severity classes (minor, major, critical). The classes each defect lists are a default that a client may tune. There are no defect zones and no inspection standard yet.
- Labelling: five reasons to print a label again: label missing, label damaged, label unreadable, wrong label, wrong dates.
