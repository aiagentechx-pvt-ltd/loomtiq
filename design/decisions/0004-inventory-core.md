# ADR-0004: An industry-neutral inventory core with a double-entry ledger

| | |
| --- | --- |
| Status | Rebuild from scratch: accepted by the owner, 24 Nov 2026. The model below: accepted by the CTO office, 25 Nov 2026, with the additions in [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) |
| Design | [inventory-design.md](../inventory-design.md) |

## Context

Inventory models that split stock across several services edit quantities in place and keep history in many separate logs. They write a GRN and its stock in different services without a shared transaction. Their units are free text, their dates are strings, and status is a set of flags ([failure modes](../inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids)). Such a model is also tied to one industry. The new inventory must serve apparel, paints and other process industries, food and discrete manufacturing.

## Decision

- Every stock change is an **immutable, double-entry movement line** from one **stock key** to another. A stock key is an interned tuple: item, variant, location, lot, serial, handling unit, status, owner.
- **Balances** are a projection, updated in the same transaction. Decrements are conditional updates, so stock cannot go negative where policy forbids it, and an unreserved issue cannot take hard-reserved stock. Locks outside the database are not used.
- **Transformation** (production, or a subcontract return that changes the item) is one movement: consumption lines into a virtual `consumption` sink, output lines from a virtual `production_output` source, and genealogy links between input and output lots. Each item is conserved on its own.
- **Onboarding stock** is posted with a dedicated `opening_balance` type from a virtual `opening` source, never as an adjustment ([ADR-0006](0006-greenfield-onboarding.md)).
- Dimensions follow the product, storage and tracking split. A versioned **tracking policy** per item turns optional dimensions on.
- **Status and ownership are dimensions**, never locations. The core statuses are fixed (`available`, `quality_hold`, `blocked`, `damaged`). Packs add reason codes.
- **Quantities** follow [technical plan](../technical-plan.md) D14 (entered quantity, unit, base quantity, catch weight), with four conversion tiers: standard, item, lot and catch weight. The tier and factor are stored on each line.
- **Lot and handling-unit attributes are typed values** defined by packs, not JSON.
- **Movement types are a data registry.** Packs may add narrower sub-types.
- **Corrections are reversals.** The ledger has no update or delete grant.
- Every command is idempotent ([ADR-0008](0008-idempotent-commands.md)).

## Consequences

- One source of truth, exact as-of queries, and a global conservation check.
- A new industry is a pack plus optional edition modules. The exit test (milestone M5) is a paints pack passing its acceptance suite with no core code change.
- Hot balance rows (WIP) need striping, and the ledger needs partitioning. Milestone M0 proves the performance targets before the build.

## Alternatives

Considered and rejected: mutable balances, async event-sourced projections, a separate inventory service, SKU-encoded variants, `jsonb` attributes, status as location, and a dedicated ledger database. Reasons are in [inventory design §15](../inventory-design.md#15-alternatives-considered).
