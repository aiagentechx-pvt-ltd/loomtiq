# Apparel pack changelog

Semver, see [ADR-0024](../../../design/decisions/0024-pack-format-and-loading.md): renaming or removing a key, or changing what a rule matches, is a major version; adding is a minor one.

## 0.3.0

- Allocation: the default policy `apparel_default` allocates oldest stock first. Shade-consistent allocation comes once lots exist.
- Stock states: stock on a production location shows as Issued to production instead of Available.

## 0.2.0

- Tracking: lot attributes (shade, width, weight per area, shrinkage), roll attributes (actual length, actual width, shade band) and handling-unit types (roll, cone, bale, bundle, carton, bag, drum, pallet).

## 0.1.1

- Stock states: a hold or a rejection in a receiving location now shows QC pending, QC hold or Rejected; only available stock there reads Received.

## 0.1.0

- Stock states: received, QC pending, QC hold, rejected, quarantine, available.
