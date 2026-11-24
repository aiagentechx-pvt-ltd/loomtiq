# ADR-0006: Greenfield onboarding; no data migration from earlier systems

| | |
| --- | --- |
| Status | Accepted by the owner, 24 Nov 2026 |
| Consistent with | The architecture summary ("no data migration") |

## Context

Converting data from earlier systems would carry the defects of converted data into the new model: free-text units, dates as text, quantities in mixed types and no enforced tenancy ([inventory design §2](../inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids)). Existing apparel clients still have to move to the new edition.

## Decision

1. No schema or transaction history from earlier systems is converted.
2. A client starts on loomtiq at a **cutover date**, with:
   - masters (org, items and variants, parties, locations, routings) and **opening balances** (stock by key, open orders as needed), loaded through `platform/migration`, which goes through the write path, so every row is validated and audited. Opening stock is posted with the dedicated `opening_balance` movement type: from the virtual `opening` location, at the tenant's cutover business date, valued at the imported unit cost ([inventory design §6.11](../inventory-design.md#611-movement-types)). It is never posted as an adjustment, so shrinkage and valuation reports stay clean;
   - a per-client cutover plan. Open work in progress either finishes in the old system or is counted into the new one as opening stock with new labels.
3. History stays readable in the old system, read-only, for the client's retention period.
4. Old barcodes printed on the floor are not resolved by the new system.

## Consequences

- The new model stays clean, with no mapping tables for old data in core.
- Each client needs a short dual-running or freeze window at cutover, and a physical count.
- Reports spanning the cutover date need both systems, or an export of the old history.

## Alternatives

| Option | Why not |
| --- | --- |
| Full migration of history | High cost and risk; it imports defects. |
| Masters only, no opening balances | Clients cannot operate without stock. Opening balances are part of onboarding, not migration. |
