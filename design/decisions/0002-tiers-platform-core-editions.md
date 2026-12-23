# ADR-0002: Four tiers: platform, core, packs and the product

|         |                                                                                                                        |
| ------- | ---------------------------------------------------------------------------------------------------------------------- |
| Status  | **Accepted by the owner and the CTO office, 21 Dec 2026**                                                              |
| Changes | [Technical plan](../technical-plan.md) D2 (adds a core tier) and the earlier choice of which modules are floor modules |

## Context

The platform holds no domain logic. If inventory, quality and purchasing were product modules, every edition (apparel, paints, food) would build its own inventory, purchasing and quality. The owner's goal is one inventory system that serves every industry.

## Decision

| Tier     | Folder                                          | Holds                                                                                                                                                                                         | May import                                                                                       |
| -------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Platform | `platform/`                                     | Technical building blocks with no domain logic (db, tenancy, iam, write, audit, ui, quantity, jobs, connect, mobile-kit…)                                                                     | platform                                                                                         |
| Core     | `core/`                                         | Industry-neutral business modules: org, access, reference, master-data, inventory, purchasing, quality, production, subcontracting, shipping, workforce, integration, reporting | platform, other core modules through their `index.ts`, with no cycles                            |
| Packs    | `packs/industry/<name>`, `packs/country/<code>` | Versioned configuration bundles, validated by zod schemas that core modules export. No code                                                                                                   | (data only)                                                                                      |
| Product  | `products/loomtiq/`                             | The loomtiq product: apps (api, web, mobile), contracts, and industry-process modules in `modules/`, each tagged with its industry (apparel: orders, cutting, sewing, tracking, packing)      | platform, core, the product's own modules. An industry's modules never import another industry's |

**An edition is configuration, not a folder.** The owner decided on 24 Nov 2026 to keep `products/`, with loomtiq as the product. That editions are configuration follows from that choice, and the owner and the CTO office accepted it on 21 Dec 2026. The apparel edition is loomtiq with the apparel pack and the apparel modules switched on. A paints edition later is the same product with the paints pack and paints modules.

Enforcement:

- Nx tags `tier:platform | tier:core | tier:product`, plus `product:loomtiq`, `industry:<name>` on industry modules, and the runtime tags, checked by `@nx/enforce-module-boundaries`.
- A CI architecture test checks the same rules again.
- The generator creates modules in each tier.

**The test for core vs industry module.** If a second industry would need the same concept with different data, it is core plus a pack. If only one industry has the process at all, it is an industry module in `products/loomtiq/modules/`. Examples: a cut docket is apparel-only; a lot with attributes is core.

## Consequences

- loomtiq is one set of deployables (one API image, one web build, one mobile app). Which industry modules and packs are active is configuration.
- Core modules must not know about any industry. Industry behaviour comes in through pack data, decision tables (`platform/rules`) and events that industry modules handle.
- One industry's modules can never import another's (`industry:<name>` tags), so apparel and paints cannot couple.

## Alternatives

| Option                                        | Why not                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Domain logic in `platform/`                   | Breaks the "platform holds no domain logic" rule, which keeps platform reusable and small. |
| Shared domain as npm packages in another repo | Version skew and slower changes, for no gain inside one monorepo.                          |

## Amendment, 23 Dec 2026: finance-core removed

The owner decided on 23 Dec 2026 that loomtiq is a manufacturing execution system only: the shop floor, the supplier portal and order management. Account ledgers, account groups and finance parties are not part of it, so the `finance-core` module is removed from the core tier, with its routes, permissions and tables. Migration `platform/periods/infra/migrations/0003_drop_finance_core.sql` drops its schema from databases that have it.

Financial years stay where document numbers and posting periods need them: `platform/numbering` and `platform/periods`.
