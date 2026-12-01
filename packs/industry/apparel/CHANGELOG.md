# Apparel pack changelog

Semver, see [ADR-0024](../../../design/decisions/0024-pack-format-and-loading.md): renaming or removing a key, or changing what a rule matches, is a major version; adding is a minor one.

## 0.1.1

- Stock states: a hold or a rejection in a receiving location now shows QC pending, QC hold or Rejected; only available stock there reads Received.

## 0.1.0

- Stock states: received, QC pending, QC hold, rejected, quarantine, available.
