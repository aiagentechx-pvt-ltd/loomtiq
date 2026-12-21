# ADR-0024: Packs, version 0: JSON data, validated by core schemas, loaded by the host

|           |                                                                                                                                                                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | Accepted by the owner and the CTO office (D23), 25 Nov 2026                                                                                                                                                                                                                                                                                                |
| Builds on | [ADR-0002](0002-tiers-platform-core-editions.md) (the `packs/` tier), [ADR-0003](0003-editions-and-packs-on-main.md) (industry differences are packs), the [platform plan §3.1](../platform-plan.md) ("packs are data, validated by zod schemas that core modules export"), technical plan D32 (country packs) and D38 (configuration lifecycle: not used) |

## Context

Core modules hold no industry words or rules (rule 8). The first one that needs a pack is inventory: the stock-state labels and the classifier's rules (INV-T07, INV-T08). The platform plan calls for "the pack mechanism" in Phase 2: per-tenant pack versions (`apparel@1.4.0`), upgraded on purpose after a preview. That machinery doesn't exist, and the configuration lifecycle it would ride on is marked "not used". Inventory needs a pack now, so it needs a small format that the later mechanism can keep.

## Decision

1. **A pack is a folder of JSON files,** never code: `packs/<kind>/<name>/` with `kind` `industry` or `country`. `pack.json` holds `id`, `kind`, `version` (semver) and a one-line description. Each core module's data sits under the module's name and a topic: `packs/industry/apparel/inventory/stock-states.json`.
2. **Each core module owns the schema of its topics.** It exports, from its public `index.ts`, a zod schema per topic and one list of its topics (for inventory: `stock-states` → labels and rules, using `stockStateRulesSchema` from INV-T07). A pack file for a topic no module declares is an error.
3. **Words a person reads come from the translation catalogue.** A pack's data names message keys (`pack.apparel.stockState.qc_pending`); the pack ships the words in `i18n/<language>.json`, and the host adds them to the catalogue. A pack file holds no display text of its own.
4. **CI validates every pack.** A `tools/packs` check reads each pack, validates `pack.json`, every topic file against its module's schema, and every message key against the pack's own catalogue files, and fails on anything unknown. Each pack is an Nx project tagged `tier:pack` so the check runs when it changes; the lint rules let nothing import a pack except the product host and `tools/`.
5. **Version 0 loading: by the host, at start, for the whole deployment.** The product host (`products/loomtiq/apps/api`, and the web app for its words) reads the packs its edition switches on, validates them with the same schemas, and gives each module its data through a port the module defines. A module never reads files.
6. **Versions:** semver in `pack.json`. Renaming or removing a key, or changing what a rule matches, is a major version; adding is a minor one. Every pack keeps a short changelog.

**Not in version 0, and left to the Phase 2 pack mechanism:** different pack versions per tenant, upgrading a tenant's pack with a preview, packs stored in the database, and overriding pack data per tenant (that is settings or decision tables, ADR-0003 §3).

## Consequences

- INV-T08 can ship the apparel stock states as data, and paints can follow with its own pack and no code change.
- A pack change is a code-review change on `main`, deployed with the release. That is acceptable until a tenant needs a different version from another tenant.
- The edition's list of packs (ADR-0002) becomes real: the host reads it.

## Alternatives

| Option                               | Why not                                                                                            |
| ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Packs as TypeScript modules          | A pack would be code: harder to review as data, and it could import anything                       |
| Packs in the database from the start | Needs the configuration lifecycle (D38, not used) and per-tenant upgrades, which nothing needs yet |
| Each module reads its own files      | Couples core modules to the file system and to `packs/`, against the tier rules                    |
