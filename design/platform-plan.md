# loomtiq platform plan

|           |                                                                                                                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | Proposed, 24 Nov 2026. The owner decisions in §1 are taken; the rest needs CTO office approval.                                                                                                                        |
| Audience  | Engineering, product and the CTO office                                                                                                                                                                                |
| Read with | [Inventory design](inventory-design.md), [Operating model](operating-model.md), [Engineering standards](engineering-standards.md), [Requirements baseline](requirements-baseline.md), [Decisions](README.md#decisions) |

## 1. What we are building, and what is already decided

**loomtiq** is a new, industry-neutral manufacturing platform. It holds the platform and the business core (organisation, masters, inventory, purchasing, quality, production, shipping). Industry **editions** sit on top: **apparel** first, then paints and others. Existing apparel clients move onto the apparel edition, and each client's current systems are retired one client at a time.

**Priorities (owner, 24 Nov 2026).** The fixed controls (tenant isolation, exact numbers, one write path, security, unchanged history) are constraints, never traded. Above everything else, **readability and maintainability come first, together with scalability**. That means the scalability of the system and of how many developers and agents can build it in parallel. Delivery speed comes after both. The tie-break: scalability backed by a measured need justifies extra complexity, kept in one reviewed place, and unmeasured "for scale" code loses to readability. See [development at scale §1](development-at-scale.md#1-priorities).

Decisions taken by the owner on 24 Nov 2026:

| #   | Decision                                                                                                                                                         | Record                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Build loomtiq as a **new monorepo** at `loomtiq`, with its own platform, the apparel domain design and the engineering standards of this plan.                   | [ADR-0001](decisions/0001-loomtiq-monorepo.md)                              |
| 2   | Customers and industries differ by **editions and packs on `main`**. Long-lived client or industry branches are not allowed; release branches are short-lived.   | [ADR-0003](decisions/0003-editions-and-packs-on-main.md)                    |
| 3   | **Greenfield onboarding.** There is no data migration from earlier systems. Clients start with masters and opening balances imported through the import toolkit. | [ADR-0006](decisions/0006-greenfield-onboarding.md)                         |
| 4   | The handheld app is a **native Expo app in the same monorepo**. It includes Zebra scanning support: DataWedge set-up and a scanner input buffer.                 | [ADR-0005](decisions/0005-native-expo-field-app.md)                         |
| 5   | **Inventory is redesigned from scratch** as an industry-neutral core.                                                                                            | [ADR-0004](decisions/0004-inventory-core.md), [design](inventory-design.md) |

Proposed by this plan and awaiting approval:

- versioning and release ([ADR-0007](decisions/0007-versioning-and-release.md));
- idempotent commands ([ADR-0008](decisions/0008-idempotent-commands.md));
- progressive delivery ([ADR-0009](decisions/0009-progressive-delivery.md));
- enterprise identity ([ADR-0010](decisions/0010-enterprise-identity.md)).

How we decide, ship and run is in the [operating model](operating-model.md).

## 2. Inputs and what each one gives us

| Input                                             | What it gives us                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The platform and tooling**                      | An Nx and pnpm modular monolith with 21 platform projects. NestJS 11 API, React 19 web, antd 6.6.8, PostgreSQL with Drizzle and forced row-level security, DBOS workflows, the module generator, the `AGENTS.md` rules, CI and promotion workflows, the Claude Code setup, and the supporting modules (org, access, reference, master-data, workforce).       |
| **The apparel domain design**                     | The floor-module flow and domain events, SMV in routing versions, versioned inbound APIs, save conflicts, reporting read models, one shell with a floor mode, UX documents, tokens and wireframes.                                                                                                                                                            |
| **Apparel requirements**                          | The capability catalogue, business rules, the enum vocabulary, background processing to build as workflows, and the floor's real-world edge cases. See the [requirements baseline](requirements-baseline.md).                                                                                                                                                 |
| **Floor hardware needs**                          | Zebra DataWedge set-up, the scanner input buffer and scan validation, the stale-session and version-check patterns, and the list of floor screens for prioritisation.                                                                                                                                                                                         |
| **Engineering guides** (two reviews, 22 Nov 2026) | 2026 standards and starter rules for a manufacturing and warehouse repository. They give the **engineering standards** (type-aware lint, hooks, coverage gates, supply-chain scanning, container hardening, vulnerability SLAs) and the **warehouse domain rules**, which the inventory design adopts. See [Engineering standards](engineering-standards.md). |

## 3. Architecture

### 3.1 Tiers

```text
loomtiq/
  platform/        technical building blocks; no domain logic
    db tenancy iam auth write audit testing ui schema decimal quantity money
    periods numbering jobs rules settings entitlements files notify migration ai
    + connect (outbox/inbox, connectors), observability, i18n and tokens (universal), mobile-kit
  core/            industry-neutral business modules (new tier)
    org access reference master-data inventory purchasing quality production
    subcontracting shipping workforce integration reporting
  packs/           versioned configuration bundles, no code
    industry/apparel  industry/paints  ...   country/in  country/bd  ...
  products/
    loomtiq/       the product
      apps/api  apps/web  apps/mobile
      contracts/
      modules/     industry-specific modules, tagged by industry
                   (apparel: orders cutting sewing tracking packing)
  tools/           generator, lint rules, licence check
  design/          this plan, decisions, UX
```

**Boundary rules.** Nx tags and `@nx/enforce-module-boundaries` enforce them, and a CI architecture test checks them again.

| Tier tag                           | May import                                                        | Never imports                                  |
| ---------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------- |
| `tier:platform`                    | platform                                                          | core, products                                 |
| `tier:core`                        | platform, other core modules through their `index.ts` (no cycles) | products                                       |
| `tier:product` (`product:loomtiq`) | platform, core, the product's own modules                         | another industry's modules (`industry:<name>`) |

**An edition is configuration** (accepted with ADR-0002; it follows from the owner's 24 Nov 2026 choice of `products/loomtiq`): the apparel edition is loomtiq with the apparel pack and apparel modules switched on ([ADR-0002](decisions/0002-tiers-platform-core-editions.md)).

Supporting rules:

- **Runtime tags.** The `runtime:universal | web | server` tags stay, and `runtime:mobile` is added. The mobile app may import only `universal` projects.
- **Packs are data.** They are validated by zod schemas that core modules export, and loaded through the configuration lifecycle. A pack never contains code ([ADR-0003](decisions/0003-editions-and-packs-on-main.md)).

**Why a core tier?** `platform/` holds no domain logic. If inventory were a product module, every edition (apparel, paints, food) would rebuild inventory, purchasing and quality. The core tier keeps the "platform has no domain" rule and still shares the business core across editions ([ADR-0002](decisions/0002-tiers-platform-core-editions.md)).

### 3.2 Module anatomy

Every module has the shape the generator creates, and the generator creates core and edition modules too:

- `domain/`, `application/`, `infra/` (Drizzle schema, repositories, forward-only migrations), `api/`;
- an optional `ui/` and `tests/`;
- `index.ts`, `README.md`, `AGENTS.md`.

Each module owns one PostgreSQL schema. Cross-module calls go through public functions; cross-module reactions go through outbox events.

### 3.3 The main platform rules

- Tenant isolation is forced by row-level security and checked in CI.
- There is one write path (`platform/write`): permission, validation, scope, version check, audit, and now idempotency ([ADR-0008](decisions/0008-idempotent-commands.md)).
- Money and quantities are exact decimals. A quantity always carries its unit.
- A business date and an instant are separate. History never changes: forward-only migrations, and nothing is deleted.
- Raw SQL is allowed only in reviewed `*.sql-escape.ts` files.
- Screens use `platform/ui` only. Nothing about a country lives in module code; country behaviour is a country pack.

### 3.4 The org hierarchy for apparel

The hierarchy is effective-dated, and its **level names are tenant settings** ([ADR-0017](decisions/0017-effective-dated-org-hierarchy.md)). Apparel names the levels Head Office → SBU → Factory, and the factory is the branch.

**Lines, sections and workstations** are not org units. They are **work centres in `core/production`**. They have capacity, shifts and routings; they have no legal or accounting meaning.

## 4. Platform conventions

These conventions keep the platform neutral. A new platform file follows them.

| Where                            | Convention                                                                                                                                     |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `platform/db/src/roles.ts`       | The application role is the fixed name `loomtiq_app` (not configuration): it names the platform, and migrations need a fixed grant target      |
| `platform/jobs/src/constants.ts` | Service and worker names derive from edition config                                                                                            |
| `platform/iam`                   | Clients and branding are per edition. A **native mobile client** (PKCE, custom-scheme redirect) is added                                       |
| `platform/testing`               | Neutral database names; a seed per edition                                                                                                     |
| `platform/ui/shell`              | Navigation comes from each edition's route registry, never from platform                                                                       |
| `eslint.config.mjs`              | Tier rules from §3.1; the web glob includes `modules/<m>/ui`                                                                                   |
| Package names                    | `@loomtiq/*` for every project                                                                                                                 |
| Module routes                    | Under `/v1/<module>/…` ([engineering standards §9](engineering-standards.md#9-api-design)); OIDC sign-in routes under `/auth` stay as they are |

## 5. Where each apparel capability lands

Every apparel capability maps to a core module or an apparel edition module.

| Capability                                                                 | Lands in                                                                                                                                           | Tier            |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Inventory management                                                       | inventory (ledger, allocation, picking, transfers, disposal as scrap)                                                                              | core            |
| Material movement                                                          | inventory (issues, transfers); shipping (gate pass)                                                                                                | core            |
| Warehouse management                                                       | purchasing (GRN), inventory (stores and locations), reference (units of measure)                                                                   | core            |
| Finished-goods warehouse                                                   | inventory (FG locations, cartons as handling units), shipping (picking)                                                                            | core            |
| Supplier management                                                        | purchasing (suppliers, POs, packing lists)                                                                                                         | core            |
| Subcontracting                                                             | subcontracting                                                                                                                                     | core            |
| Inspection and quality management                                          | quality (inspection lots, hold and release, defects, escalations). Fabric 4-point and AQL come from the apparel pack                               | core            |
| Human resources                                                            | workforce                                                                                                                                          | core            |
| Unit management                                                            | org, production (work centres: lines and sections), master-data                                                                                    | core            |
| Integrations with outside systems                                          | integration (versioned inbound APIs), platform `connect`                                                                                           | core / platform |
| Packing and dispatch                                                       | shipping (dispatch sets, shipments, documents)                                                                                                     | core            |
| Background jobs                                                            | DBOS workflows inside the owning modules (`platform/jobs`)                                                                                         | —               |
| Order management                                                           | **orders** (buyer PO, style order, MO, size-colour breakdown). Styles become items with colour and size axes in master-data; BOMs go to production | edition         |
| Sewing planning: marker, dockets, lay-cut reporting, cut bundle, cut ratio | **cutting**                                                                                                                                        | edition         |
| Sewing planning: sewing jobs, FR plan, processing jobs, downtime           | **sewing**; downtime and work orders go to core production                                                                                         | edition / core  |
| Production tracking                                                        | **tracking** (operation scans, bundle routes, embellishment out and back)                                                                          | edition         |
| Packing                                                                    | **packing** (prepacks, carton build on inventory handling units)                                                                                   | edition         |
| Dashboards and reports                                                     | Reporting read models                                                                                                                              | core            |

## 6. Mobile

The full decision is [ADR-0005](decisions/0005-native-expo-field-app.md). In short:

- `products/loomtiq/apps/mobile` is an Expo development build. It follows [ADR-0005](decisions/0005-native-expo-field-app.md).
- A new **`platform/mobile-kit`** (`runtime:mobile`) holds the parts every industry needs:
  - Zebra DataWedge setup and the scanner input buffer;
  - the camera fallback;
  - the scan validators;
  - an offline command queue on SQLite, where every command carries an idempotency key;
  - a retry policy with backoff;
  - the stale-working-day check;
  - the minimum-version gate;
  - IAM sign-in with PKCE, tokens in secure storage;
  - shared-device badge and PIN sign-in.
- Screens are rebuilt against the new contracts, prioritised by floor usage. Inventory flows come first (receive, put-away, transfer, move handling unit, pick), then cut-bundle transfer, operation reporting, cartoning and inspection.
- Each client's earlier apps keep serving it until it cuts over. They are not extended.

## 7. Versioning and release

The full decision is [ADR-0007](decisions/0007-versioning-and-release.md). In short:

- **One semantic version for the monorepo**, `vMAJOR.MINOR.PATCH`. Every edition image built from a commit carries it. It replaces the `1.<run>.0` tags used today.
- **Conventional Commits**, enforced by commitlint in a husky hook and again in CI. **release-please** opens the release PR, writes `CHANGELOG.md` and tags `main`.
- **Build once, promote many.** The same image digest moves dev → rc → alpha → production with the `_promote.yml` workflow. Production promotion is restricted to the devops team.
- **Branches.** Trunk-based development on `main` with short-lived `feature/<issue>-<slug>` branches. `release/x.y` is cut only to stabilise or hotfix, and merged back. There are no long-lived client, industry or environment branches. Environment branches become build profiles.
- **Packs** have their own versions (`apparel@1.4.0`). A tenant upgrades its pack on purpose, after a preview.
- **APIs.** Contracts are additive within a major version. A breaking change gets a new versioned route, and the old one stays for at least one minor release so devices in the field can catch up. The OpenAPI drift check guards this.
- **Mobile.**
  - `versionName` follows SemVer and `versionCode` only increases.
  - EAS build profiles replace environment branches.
  - The server publishes a minimum app version per tenant.
  - Over-the-air updates ship only JavaScript-only fixes within the same native runtime version.
- **Database.** Migrations are forward-only and checksummed. They use expand-then-contract so a release can roll out without downtime.

## 8. Engineering standards and operating model

The [operating model](operating-model.md) adopts the practices product companies use beyond code. Each one has a small "minimum version" and a phase gate, and §8 of that document lists what we leave out and why:

- **Decide:** working backwards (PR/FAQ), design docs, API review, threat models.
- **Build:** sloppy code prevented while it is written (context, generators, hooks; [AI-assisted development](ai-assisted-development.md)), two-key review with readability certification ([readability](readability.md)), small PRs and fast reviews, flags with expiry dates, zero module-boundary violations, flaky-test rules.
- **Ship:** per-tenant flag rings, deploy windows set by factory shifts.
- **Run:** SLOs per user journey with error budgets, readiness reviews, incident severities and postmortems, game days, static stability.
- **Secure:** SLSA Build L2, OpenSSF Scorecard, enterprise SSO and SCIM.
- **Measure:** DORA metrics, product north-star, cost per tenant.

[Engineering standards](engineering-standards.md) lists every code-level rule, its source and whether loomtiq already enforces it. The main additions to today's baseline:

- **Type-aware lint.** typescript-eslint `strictTypeChecked` and `stylisticTypeChecked` with `projectService`, where today's config uses `strict`. `no-explicit-any`, the `no-unsafe-*` rules, `no-floating-promises` and `switch-exhaustiveness-check` are errors.
- **Domain lint.** `new Date()`, `Date.now()` and `parseFloat` are banned in `domain/`; time comes from an injected clock. `moment` is banned. Every disable comment must name a rule and give a reason.
- **TypeScript.** `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` repo-wide; today only two projects have them.
- **Hooks.** `.githooks/pre-commit` (ESLint and Prettier on staged files, through `core.hooksPath`, #767) and `.githooks/pre-push` (a secret scan, #164) are in place; commitlint and an `.editorconfig` are still to come.
- **Coverage gates.** 85% lines and 80% branches on core and platform. Property tests for quantity, unit and allocation maths.
- **Supply chain.** Renovate or Dependabot (Dependabot is on today), `pnpm audit`, Semgrep (on pull requests into `main`, #171), Trivy image scans, a CycloneDX SBOM signed with cosign, and kube-linter.
- **Containers.** Slim or distroless base pinned by digest, non-root user, tini, a healthcheck, and production dependencies only.
- **Security SLAs.** Fix critical findings in 7 days, high in 30 and medium in 90, each with an owner and a due date.

## 9. Roadmap

Phases run in order, and each one ends when its exit criteria pass in CI and a demo is accepted. Squads estimate the duration of each phase at kickoff; this plan does not guess dates.

| Phase                                | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Exit criteria                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0. Decide and secure** (now)       | Accept the ADRs; create the loomtiq GitHub org, repository, project board and CODEOWNERS; write PR/FAQs for the apparel edition, the inventory core and the field app                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | ADR-0001 to 0010 accepted; the three PR/FAQs reviewed                                                                                                                                                                                                                                                                                         |
| **1. Foundation**                    | Apply the platform conventions (§4); add the tiers and tags; extend the generator to core, edition and pack; adopt the standards and CI gates; set up release-please and promotion; add SLSA L2 provenance and OpenSSF Scorecard; add the flag namespace; add the IAM native client; set up the development-time controls ([AI-assisted development §6](ai-assisted-development.md#6-rollout): AGENTS.md readability card and loop, command/query/screen/migration generators, hooks and rule loading for Claude Code, Cursor and Antigravity ([AI coding tools](ai-coding-tools.md)), editor settings) and the two-key review (readability teams, ruleset, readability-reviewer agent); baseline the existing code for the new lint rules; remove the shared-file hotspots and turn on the merge queue ([development at scale §4](development-at-scale.md#4-hotspots-shared-files-and-how-we-remove-them)); deploy an empty apparel edition to staging | CI green with every gate; the generator creates each tier; the two-tenant suite passes; a deliberately sloppy sample change is caught in each AI tool on Windows, including the stop check ([AI coding tools §9](ai-coding-tools.md#9-phase-1-acceptance-test-in-each-tool-on-windows)); staging deploy is promoted by digest with provenance |
| **2. Core masters**                  | org (apparel level names), access, reference (units and conversions), master-data (items, variant axes, attribute definitions, parties), settings, entitlements, numbering; the pack mechanism with apparel and paints skeleton packs; import toolkit for masters and opening balances                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Two tenants, one apparel and one paints, load their packs and masters with no code difference                                                                                                                                                                                                                                                 |
| **3. Inventory core**                | Inventory milestones M0 to M3 ([inventory design §14](inventory-design.md#14-delivery-milestones)); purchasing GRN; quality hold and release; subcontracting; mobile app v0 (mobile-kit plus inventory flows); journey SLOs and burn-rate alerts; per-tenant rate limits; start collecting SOC 2 / ISO 27001 evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Industry acceptance suites pass for apparel, paints and food samples; the §4.2 targets are met; SLO dashboards live                                                                                                                                                                                                                           |
| **4. Apparel floor**                 | orders, cutting, sewing, tracking, packing; core production and shipping; workforce; mobile floor screens; SSO, SCIM and audit export ([ADR-0010](decisions/0010-enterprise-identity.md)); on-call and incident process live; first game day                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | **Readiness review passed** ([operating model §4.3](operating-model.md#43-readiness-reviews)) and a backup restore test passed, then **pilot apparel client live**, onboarded greenfield and rolled out by flag rings                                                                                                                         |
| **5. Depth, second industry and GA** | Inventory M4 (valuation, finance posting, as-of) and M5 (paints pack); reporting read models; remaining clients cut over one at a time; each client's earlier systems retired                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **Third-party penetration test passed** before GA; the paints suite passes with no core code change; earlier systems are switched off for every migrated client                                                                                                                                                                               |

**While this runs:** clients' earlier systems get security and critical fixes only. A client cuts over when the apparel edition covers its flows. At cutover, open work in progress either finishes in the old system or is counted into the new one as opening balances, chosen per client in the cutover plan. Bundles and cartons in the old system are not relabelled; they leave the floor before cutover or are counted in with new labels.

## 10. Open questions for the owner

| #   | Question                                                                                                                          | Why it matters                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Q1  | Which GitHub organisation owns loomtiq, on which plan?                                                                            | The two-key review needs rulesets on a private repository, which requires GitHub Pro, Team or Enterprise Cloud |
| Q2  | Does another product later move onto loomtiq's platform, or do the platforms evolve separately?                                   | Two copies of one platform drift. Each fix would be made twice. Decide before Phase 2 ends.                    |
| Q3  | Is ERP integration outside the repository, in a separate integration service?                                                     | Shapes `core/integration` and finance posting                                                                  |
| Q4  | Languages: the design assumes English only, but the app must support more than one language. Which languages does the pilot need? | i18n catalogue scope; country packs (`bd`, `in`, …)                                                            |
| Q5  | Hosting: Kubernetes or a simpler demo stack?                                                                                      | Phase 1 deploy target                                                                                          |
| Q6  | Which client pilots the apparel edition, and can it share real volumes for the inventory M0 spike?                                | Validates the performance targets                                                                              |
| Q7  | Is inventory valuation needed at the first go-live?                                                                               | Moves inventory M4 earlier                                                                                     |
| Q8  | Which second industry, and is there a design partner?                                                                             | Paints is assumed                                                                                              |
| Q9  | How does each client install the handheld app: managed Google Play, the client's device management, or sideloaded APKs?           | Decides how mobile rings run ([ADR-0009](decisions/0009-progressive-delivery.md))                              |
| Q10 | How many engineers and teams will build loomtiq, and who is the single-threaded owner of the apparel edition?                     | Sizes the operating model: on-call, review load, how many modules run in parallel                              |
