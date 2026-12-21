# loomtiq design

loomtiq is an industry-neutral manufacturing platform. Apparel is its first edition, and paints and other industries follow. It replaces the systems that apparel clients run today.

## Read in this order

1. [Platform plan](platform-plan.md): what we are building, what is decided, the architecture, what we build on, the module map, mobile, versioning and the roadmap.
2. [Inventory design](inventory-design.md): the from-scratch, multi-industry inventory core.
   - [Inventory product scope](inventory-product-scope.md): the industries and operating models every inventory decision is tested against, the gaps they open, and the sources.
   - [Integration design](integration-design.md): the first slice of `core/integration` under ADR-0012: five outward stock flows, one file adapter, the outbox and intake, delivery states, mappings and the daily stock check.
3. [Operating model](operating-model.md): how we decide, build, ship, run, secure and measure. These are product-company practices sized for our team, with what we deliberately leave out.
4. [AI-assisted development](ai-assisted-development.md): how sloppy code is stopped while it is written, and the supportability rules that keep AMS costs down and SLAs met.
5. [AI coding tools](ai-coding-tools.md): Claude Code plans and reviews, Cursor and Antigravity build. One set of rules and checks for all three, and the issue as the handoff.
6. [Development at scale](development-at-scale.md): the priority order (readability and maintainability first, with scalability), and how many developers and agents work in parallel without conflicts.
7. [Readability guide](readability-guide.md) (rules R1–R25) and [readability programme](readability.md): two-key review and readability certification.
8. [Engineering standards](engineering-standards.md): the rules every pull request meets, including API design.
9. [Requirements baseline](requirements-baseline.md): the capabilities an apparel manufacturer needs and where each part lands in loomtiq.
10. [Warehouse go-live plan](warehouse-go-live-plan.md): Phase 1 for the first warehouse client (fabric and cones, file exchange, 4-point, Android handhelds, Zebra printers). Accepted by the owner, 16 Dec 2026.

Runbooks: [deploy loomtiq on the droplet](runbooks/deploy-droplet.md), the services, images, Traefik rules, first owner, backups, rollback and the live-steps checklist.

Screen mockups for the warehouse, inspection, inventory and connector screens are in [screens/](screens/README.md).

Templates: [design doc](templates/design-doc.md), [postmortem](templates/postmortem.md).

Tasks ready for an implementer are under [tasks/](tasks/), one folder per area. The [sign-in page redesign](tasks/sign-in/T01-sign-in-page-redesign.md) is one example.

## Decisions

An architecture change needs an ADR here and CTO office approval. Files are `decisions/NNNN-slug.md`, numbered in order and never reused.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](decisions/0001-loomtiq-monorepo.md) | loomtiq is a new, industry-neutral platform monorepo | Accepted (owner) |
| [0002](decisions/0002-tiers-platform-core-editions.md) | Four tiers: platform, core, packs and editions | Proposed |
| [0003](decisions/0003-editions-and-packs-on-main.md) | Industries and clients differ by editions and packs on `main`, not by branches | Accepted (owner) |
| [0004](decisions/0004-inventory-core.md) | Industry-neutral inventory core with a double-entry ledger | Accepted (CTO office, 25 Nov 2026) |
| [0005](decisions/0005-native-expo-field-app.md) | Native Expo field app in the monorepo, with a shared mobile kit | Accepted (owner) |
| [0006](decisions/0006-greenfield-onboarding.md) | Greenfield onboarding; no data migration from earlier systems | Accepted (owner) |
| [0007](decisions/0007-versioning-and-release.md) | Versioning and release: SemVer, Conventional Commits, release-please, promote by digest | Proposed |
| [0008](decisions/0008-idempotent-commands.md) | Every write command is idempotent | Accepted (CTO office, 25 Nov 2026) |
| [0009](decisions/0009-progressive-delivery.md) | Progressive delivery in a shared multi-tenant deployment: flag rings, safe schema changes, canary by traffic share | Proposed |
| [0010](decisions/0010-enterprise-identity.md) | Enterprise identity: SSO federation and SCIM provisioning in `platform/iam` | Proposed |
| [0011](decisions/0011-inventory-allocation-and-stock-segregation.md) | Inventory additions: configurable allocation policy, order-segregated stock, measured attributes, store classes, approvals | Accepted (CTO office, 25 Nov 2026) |
| [0012](decisions/0012-integration-framework.md) | Integration framework: one ERP-neutral connector core, one adapter per ERP | Accepted (CTO office, 25 Nov 2026); amended 5 Dec 2026: an ERP's decimals per unit are the entry limit and are never rounded on the way out; transfers an ERP holds as transfer purchase orders |
| [0013](decisions/0013-schema-driven-screens.md) | Schema-driven forms, grids and designer (`platform/schema`) | Accepted (25 Nov 2026) |
| [0014](decisions/0014-quantity-and-money.md) | Quantities carry their unit; decimal, quantity and money are separate packages | Accepted (25 Nov 2026) |
| [0015](decisions/0015-shell-layout-config.md) | The shell layout is one serialisable object | Accepted (25 Nov 2026); amended 4 Dec 2026: the default is the design's shell (layout G, teal) |
| [0016](decisions/0016-foreign-keys-and-module-boundaries.md) | Foreign keys inside a module and to shared masters; checked references between peer modules | Accepted (25 Nov 2026); amended 30 Nov 2026: checked IDs for every cross-module reference |
| [0017](decisions/0017-effective-dated-org-hierarchy.md) | Effective-dated organisational hierarchy | Accepted (25 Nov 2026) |
| [0018](decisions/0018-navigation-layouts.md) | Navigation layouts are rows in one table | Accepted (25 Nov 2026) |
| [0019](decisions/0019-plan-entitlements.md) | Plan entitlements in `platform/entitlements` | Accepted (25 Nov 2026) |
| [0020](decisions/0020-menu-model.md) | The menu is the code catalogue, filtered by plan and role, arranged by settings | Accepted (25 Nov 2026) |
| [0021](decisions/0021-file-storage-adapters.md) | File storage adapters: local files by default, Azure Blob or S3 by configuration | Accepted (25 Nov 2026) |
| [0022](decisions/0022-branch-step-in-the-product.md) | The branch step after sign-in lives in the product, not in the identity service | Accepted (25 Nov 2026) |
| [0023](decisions/0023-shared-device-sign-in.md) | Shared-device sign-in: enrolled devices, badge and PIN | Accepted (CTO office, 25 Nov 2026) |
| [0024](decisions/0024-pack-format-and-loading.md) | Packs, version 0: JSON data, validated by core schemas, loaded by the host | Accepted (CTO office, 25 Nov 2026) |
| [0025](decisions/0025-purchasing-and-goods-receipt.md) | Purchasing and goods receipt: `core/purchasing`, parties in master data, gate in its own module | Accepted (CTO office, 30 Nov 2026); amended 7 Dec 2026: an inbound gate visit in `core/gate` and a waiting charge recorded at confirm |
| [0026](decisions/0026-quality-and-inspection.md) | Quality and incoming inspection: core decides, editions register scoring methods; sold on its own | Accepted (CTO office, 30 Nov 2026) |
| [0027](decisions/0027-item-master-in-master-data.md) | The item master lives in `core/master-data`; modules keep read-only copies | Accepted (CTO office, 30 Nov 2026) |
| [0028](decisions/0028-inventory-tracking-m2.md) | Inventory tracking for M2: lots, one typed attribute table, containers inside containers from pack data, genealogy exact or derived, serials and GS1 scanning | Accepted (CTO office, 5 Dec 2026); amended 7 Dec 2026: one identity with barcode, QR or RFID carriers by configuration, and supplier code aliases |
| [0029](decisions/0029-stock-count-with-freeze.md) | Stock count with freeze: a count locks its places against movements until it is posted or cancelled | Accepted (CTO office, 14 Dec 2026) |
| [0031](decisions/0031-supplier-portal.md) | Supplier portal: supplier users in the client's organisation, scoped by the database | Accepted (CTO office, 14 Dec 2026) |
| [0032](decisions/0032-scope-once-per-request.md) | Resolve the scope once per request, reuse it in the write path, allocate document numbers last | Accepted (CTO office, 14 Dec 2026) |

## The technical plan

- [Technical plan](technical-plan.md): decisions D1 to D41, which the code cites as "technical plan D<number>". ADR-0013 to ADR-0022 hold the decisions the code links to. A loomtiq ADR always wins over the plan.
