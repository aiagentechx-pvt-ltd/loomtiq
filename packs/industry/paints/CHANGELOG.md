# Paints pack changelog

Semver, see [ADR-0024](../../../design/decisions/0024-pack-format-and-loading.md): renaming or removing a key, or changing what a rule matches, is a major version; adding is a minor one.

## 0.1.0

First release. The host does not load this pack until editions by configuration (ADR-0035) is built.

- Tracking: handling-unit types (can, pail, drum, IBC, bag, carton, pallet). An IBC stands on its own base, so a pallet does not carry one. Two lot attributes: solids in percent and flow cup time in seconds (viscosity read in a flow cup). Density, viscosity in millipascal seconds, colour difference, gloss, fineness of grind and VOC wait for their units (#143).
- Stock states: received, awaiting QC, QC hold, rejected, quarantine, issued to production, available.
- Place zones: `general` (takes available) and `quarantine` (takes quality hold, blocked and damaged).
- Allocation: the default policy `paints_default` allocates oldest stock first. First expired first comes with ADR-0038.
- Quality: seven defects in three severity classes (minor, major, critical). The classes each defect lists are a default that a client may tune. There are no defect zones and no inspection standard yet.
- Labelling: five reasons to print a label again: label missing, label damaged, label unreadable, wrong label, wrong dates.
