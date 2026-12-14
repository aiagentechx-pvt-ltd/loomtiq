# loomtiq technical plan

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026. The decisions that an ADR changed say so and link to the ADR |
| Audience | Engineering and the CTO office |
| Read with | [Platform plan](platform-plan.md), [Engineering standards](engineering-standards.md), [Decisions](README.md#decisions) |

## How to read this plan

The code cites its reasons with comments such as "technical plan D14". The numbers D1 to D41 stay fixed, so every such comment stays correct. A number is never reused or renumbered. A decision loomtiq doesn't use keeps its number and is marked "not used".

Each decision has three parts:

- **Decision**: what was decided.
- **Why**: the reason.
- **What it means for code**: what a developer or an AI assistant does differently because of it.

Where an ADR decides differently, the entry says so and links the ADR. An ADR always wins over this plan. The decisions of ADR-0013 to ADR-0022 (accepted on 25 Nov 2026) add detail to several entries below.

## Principles

1. **One deployable, strict module boundaries.** A modular monolith until a measured need says otherwise.
2. **The database enforces tenant isolation.** Application code is the second line of defence.
3. **One write path.** Every change is typed, permission-checked and audited, whether a person, an import, an integration or an AI assistant asks for it.
4. **Policy is data.** Customers differ through effective-dated, versioned configuration. No customer gets its own code.
5. **Nothing about a country or an industry lives in platform or core code.** It is a pack or an edition module.
6. **History never changes.** Documents keep a snapshot of what they depended on. A correction is a new document.
7. **Exact numbers.** Money and quantities are decimals end to end.
8. **Fast is a requirement.** Performance budgets are tested in CI and measured in production.

## Decision register

| # | Area | Status in loomtiq |
| --- | --- | --- |
| D1 | Architecture | Used |
| D2 | Repository | Changed by [ADR-0002](decisions/0002-tiers-platform-core-editions.md) |
| D3 | Toolchain | Used; PostgreSQL 18 instead of 16 |
| D4 | Database access | Used; see [ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md) |
| D5 | Migrations | Used |
| D6 | Tenancy | Used |
| D7 | Org hierarchy | Used; see [ADR-0017](decisions/0017-effective-dated-org-hierarchy.md) |
| D8 | Identity | Used; extended by [ADR-0010](decisions/0010-enterprise-identity.md) |
| D9 | Authorisation | Used; see [ADR-0020](decisions/0020-menu-model.md) |
| D10 | Write path | Used; extended by [ADR-0008](decisions/0008-idempotent-commands.md) |
| D11 | Audit | Used |
| D12 | Dates and periods | Used |
| D13 | Numbering | Used; leased ranges in [ADR-0005](decisions/0005-native-expo-field-app.md) |
| D14 | Money and quantity | Used; see [ADR-0014](decisions/0014-quantity-and-money.md) |
| D15 | Effective dating | Used |
| D16 | Master lifecycle | Used |
| D17 | Workflows | Used; the approval engine is not used |
| D18 | Rules | Used |
| D19 | API contract | Used |
| D20 | Files | Replaced by [ADR-0021](decisions/0021-file-storage-adapters.md) |
| D21 | Web UI | Used; see [ADR-0013](decisions/0013-schema-driven-screens.md) |
| D22 | Metadata UI | Used |
| D23 | AI | Used |
| D24 | Mobile | Changed by [ADR-0005](decisions/0005-native-expo-field-app.md) |
| D25 | Performance | Used |
| D26 | Observability | Used |
| D27 | Testing | Used |
| D28 | CI | Used |
| D29 | Hosting | Not used: undecided |
| D30 | Portals | Not used; a supplier portal is proposed in [ADR-0031](decisions/0031-supplier-portal.md) |
| D31 | Settings by org level | Used |
| D32 | Country packs | Changed by [ADR-0002](decisions/0002-tiers-platform-core-editions.md) |
| D33 | Migration toolkit | Narrowed by [ADR-0006](decisions/0006-greenfield-onboarding.md) |
| D34 | Notifications | Used |
| D35 | Time model | Used |
| D36 | Currency model | Used |
| D37 | Calendars | Used |
| D38 | Configuration lifecycle | Not used |
| D39 | Connectors | Changed by [ADR-0012](decisions/0012-integration-framework.md) |
| D40 | Documents and printing | Used in part |
| D41 | Capture and ingestion | Not used |

---

## Platform decisions

### D1: Modular monolith

**Decision.** One NestJS 11 application, built as one image and run as the API or as a worker.
**Why.** A small team needs strong consistency and simple operations.
**What it means for code.** Modules call each other in process, through each module's `index.ts`. Don't add a service, a queue or a broker for a boundary that a module boundary already gives.

### D2: Repository and module layout

**Decision.** One Nx monorepo. Shared technical code lives in `platform/`, products in `products/`. Boundary lint and generators enforce the layout. Raw SQL is allowed only in reviewed `*.sql-escape.ts` files.
**Why.** Later editions reuse the platform without forks.
**What it means for code.** Every module has `domain/`, `application/`, `infra/`, `api/`, `tests/` and an `index.ts`. A generator creates it.
**Changed by an ADR.** loomtiq adds a `core/` tier for industry-neutral business modules and a `packs/` tier for data. See [ADR-0002](decisions/0002-tiers-platform-core-editions.md). The module shape and the raw SQL rule are unchanged (root `AGENTS.md`, rules 5 and 6).

### D3: Toolchain

**Decision.** Pinned versions: Node 24 LTS, pnpm, TypeScript (strict), zod 4, Vite, Vitest, PostgreSQL.
**Why.** Current LTS lines and reproducible builds.
**What it means for code.** The versions in `package.json` and the lock file are the truth. Don't change one without the developer's approval.
**Changed by an ADR.** The database is PostgreSQL 18, not 16, locally and in CI.

### D4: Database access

**Decision.** One PostgreSQL schema per module, with Drizzle ORM. Inside a module and to shared masters a reference is a foreign key. Between peer modules it is a checked ID.
**Why.** Type-safe queries, no injection surface, and tenant safety in the database.
**What it means for code.** Queries go through Drizzle. Raw SQL goes in a `*.sql-escape.ts` file reviewed by the CTO office. The details are in [ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md).

### D5: Migrations

**Decision.** A forward-only runner with a checksum per migration. A drift check runs in CI.
**Why.** Schema changes stay safe and repeatable.
**What it means for code.** Never edit a merged migration: add a new one (root rule 7). Run `pnpm db:migrate`, then `pnpm db:migrate:check`.

### D6: Tenancy

**Decision.** Shared schema with `tenant_id`. Row-level security is forced on every table. The runtime role cannot bypass it and owns no table. The migration role owns the tables.
**Why.** A coding mistake can't leak another tenant's data.
**What it means for code.**

- A new table has `tenant_id`, forced row-level security from `@loomtiq/tenancy` and the standard columns from `@loomtiq/db`.
- The tenant setting is applied as the first statement of each transaction. An unset tenant matches no rows.
- The API refuses to start with a database role that can bypass row-level security.
- Every module passes the two-tenant isolation suite in `@loomtiq/testing`.
- A row is owned by the tenant, a company, or a branch.

### D7: Organisation hierarchy

**Decision.** Levels from company down to branch, joined by effective-dated parent links. Documents snapshot the levels that applied on their document date. Cost centre is a dimension, not a level. A tenant may leave levels unused.
**Why.** Reorganisations must not change history.
**What it means for code.** Read [ADR-0017](decisions/0017-effective-dated-org-hierarchy.md). Reports group on the snapshot columns and never walk the tree for old documents. The level names for apparel are in the [platform plan](platform-plan.md#34-the-org-hierarchy-for-apparel).

### D8: Identity

**Decision.** Sign-in is an OpenID Connect issuer in `platform/iam`, with its own database. It holds users, credentials and sessions of the issuer. It holds no roles and no permissions: those live in the product. The web app uses the authorisation-code flow with PKCE. The browser keeps only a sealed, httpOnly cookie that points at a server-side session.
**Why.** One login across editions, and server-controlled sessions.
**What it means for code.**

- Tokens carry the tenant and the user, never a role, permission, company or branch.
- The product session has three states: `active`, `locked` and `expired`.
- A person's active employee record is checked on every request.
- Never keep a token in browser storage.

**Extended in loomtiq.** SSO and SCIM: [ADR-0010](decisions/0010-enterprise-identity.md). A native mobile client: [ADR-0005](decisions/0005-native-expo-field-app.md). The branch step after sign-in: [ADR-0022](decisions/0022-branch-step-in-the-product.md).

### D9: Authorisation

**Decision.** Permission keys have the form `module.screen.action`, in kebab-case, in a catalogue that rejects duplicates. Roles are built from keys. The menu is built from grants. Segregation of duties is configurable per tenant: the creator can't approve, and one person can't approve two levels.
**Why.** The menu is a convenience. The guard on the API is the real check.
**What it means for code.** Register every key in the module's catalogue. Check it on every request. Hiding a screen is never the only control. See [ADR-0020](decisions/0020-menu-model.md).

### D10: One write path

**Decision.** Every command runs one pipeline: permission check, zod validation, scope check (a client-sent scope is stripped), date control, module rules, optimistic version check, where-used check, write, audit. Each command is a named action with an input schema, a permission key, a side-effect class (read, draft, commit or financial) and an audience.
**Why.** A person, an import, an integration and an AI assistant all take the same path, so each is validated and audited the same way.
**What it means for code.**

- Change data only through `@loomtiq/write`. Only a module's `infra/` writes that module's tables (root rule 2).
- The registry of actions is the one source for routes, screen schemas and AI tools.
- A reference to another module's record is checked in this pipeline ([ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md)).

**Extended in loomtiq.** Every command is idempotent: [ADR-0008](decisions/0008-idempotent-commands.md).

### D11: Audit

**Decision.** Append-only, one row per changed field, grouped by change set. The actor is a user, an integration, or an agent acting for a user.
**Why.** Traceability.
**What it means for code.** The database revokes update, delete and truncate on audit rows, and a trigger rejects them too. Never write an audit row by hand: the write path does it.

### D12: Dates, fiscal periods and backdating

**Decision.** A fiscal calendar per company, with periods that are `open`, `soft_closed` or `closed`. A date-control stage in the write pipeline: valid date, period derived from the date, period open, not in the future unless allowed, not backdated unless a relaxation exists. The date policy per transaction type is a decision table (D18). A backdate relaxation is a numbered, approved document with a validity window.
**Why.** Period control and an audit report of backdated postings.
**What it means for code.** The server sets the business date from the branch's time zone (D35). The client never sends it. `entry_date` and `entry_time` are system columns, separate from `document_date`. Date errors are coded errors, not free text.

### D13: Numbering

**Decision.** A gapless counter per series, allocated inside the business transaction under a lock. A template per document type. Master codes use the same service.
**Why.** Legal documents need gapless numbers. A rolled-back transaction leaves no gap.
**What it means for code.**

- Ask `@loomtiq/numbering` for every document and master code. Never compute one.
- Templates are tenant configuration, not code.
- Imports may supply codes. The counter then starts after the highest one.
- A record made offline carries a UUIDv7. Its document number is allocated at sync.

**Extended in loomtiq.** Labels printed offline use leased ranges, which are explicitly not gapless ([ADR-0005](decisions/0005-native-expo-field-app.md)). Legal numbers stay gapless.

### D14: Money, quantity and catch weight

**Decision.**

- Money is `NUMERIC(20,4)` with a currency beside every amount. Exchange rates are `NUMERIC(20,10)`.
- A quantity is `NUMERIC(20,6)` with a unit and a base quantity in the item's main unit.
- A unit price is `NUMERIC(20,6)` with a currency and the unit it is per.
- A measured value is `NUMERIC(12,3)`.
- Catch weight: an item traded by weight but counted in pieces carries two quantities, count and weight. Neither is derived from the other.
- Money and quantities travel as decimal strings. Statuses are `text` with a CHECK constraint, and codes are defined once as a `z.enum`. An unset reference is `NULL`.

**Why.** Exact arithmetic, and no mixing of units.
**What it means for code.** Never use a JavaScript number for money or a quantity (root rule 3). Use `@loomtiq/decimal`, `@loomtiq/quantity` and `@loomtiq/money`. Convert units on write, never on read. Money, quantities, statuses, foreign keys and document numbers never go in JSON columns. See [ADR-0014](decisions/0014-quantity-and-money.md).

### D15: Effective dating

**Decision.** Effective-dated rows have a validity date range and a database exclusion constraint. Ranges are stored half-open and shown with inclusive end dates. A new version closes the previous one in the same transaction.
**Why.** Contracts, rules and mappings change over time, and old documents must not change.
**What it means for code.** Use the exclusion constraint, never an application check alone. A document copies the master attributes it depends on, and its postings use that snapshot.

### D16: Master lifecycle

**Decision.** Masters are inactivated, never deleted. Where-used providers run before inactivation. Reactivation is allowed. Lookups return only active records.
**Why.** History never changes.
**What it means for code.** No delete route for a master (root rule 7). Each module registers a where-used provider. Write rules check the active status again, because a lookup alone isn't a control.

### D17: Workflows

**Decision.** Durable workflows run on DBOS Transact inside the API process, behind `@loomtiq/jobs`. There is no Redis and no message broker. The business write and the workflow checkpoint commit together. Workflow IDs are deterministic, so a retried request can't start a second run. Workflow inputs carry IDs only.
**Why.** Exactly-once business steps with one database.
**What it means for code.** Modules import `@loomtiq/jobs`, never the workflow library. Lint enforces it. Calculations are domain code, not workflow steps.
**Not carried over.** The customer-configurable approval engine of the original plan is not used. Approvals are a core capability decided in [ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md) (decision 6).

### D18: Rules

**Decision.** Decision tables on the ZEN engine, per tenant, insert-only and versioned, evaluated as of a date. They run in a sandbox of child processes with a time limit and a memory limit. A table is checked when it is saved: only input, output, decision-table and expression nodes are allowed, and every cell expression must parse.
**Why.** A tenant's table must never stall or crash the API, because the engine runs native code that a JavaScript timeout can't stop.
**What it means for code.** Tables choose routes, codes and thresholds. Calculations (rebate slabs, valuation, settlement, tax, rounding) are domain code with fixture tests. Read `platform/rules/CONVENTIONS.md`.

### D19: API contract

**Decision.** zod contracts are shared by web, mobile and API. OpenAPI is generated from them, with a drift check in CI.
**Why.** One definition of every request.
**What it means for code.** Define the contract first. Validate at the edge with zod and trust the types inside (R11). Never hand-write a client type that a contract already gives.

### D20: Files

**Decision.** Object storage behind `@loomtiq/files`, with keys prefixed by tenant.
**Why.** Images, contracts, slips and attachments.
**What it means for code.** Use the ports, never a storage SDK in a module.
**Replaced.** The original single S3-compatible store is replaced by a choice of adapters: [ADR-0021](decisions/0021-file-storage-adapters.md).

### D21: Web UI

**Decision.** React 19 and a Vite single-page app on Ant Design 6, wrapped in `@loomtiq/ui`. AG Grid Community for spreadsheet-style screens, TanStack Table for schema-driven lists and line items, TanStack Query, react-hook-form and zod. ProComponents is adopted only when its release for the current Ant Design major is stable. The look comes from tokens and layout, not from overriding `.ant-*` classes. A `translate()` catalogue exists from day one.
**Why.** A complete, mature component library, and one place to replace it.
**What it means for code.**

- Screens use `@loomtiq/ui` only. Don't import `antd` in core or edition code, and don't override `.ant-*` styles (root rule 9). A lint rule enforces it.
- Don't add a component library, form library or icon package that this decision doesn't name.
- Read `platform/ui/DESIGN.md` first.
- AG Grid Community has no server-side row model, so the grid adapter builds paging itself.
- User-facing text goes through the translation catalogue (root rule 8).

See [ADR-0013](decisions/0013-schema-driven-screens.md), [ADR-0015](decisions/0015-shell-layout-config.md) and [ADR-0018](decisions/0018-navigation-layouts.md).

### D22: Metadata-driven screens

**Decision.** The backend sends a view schema built from the action registry, contracts, permissions and tenant configuration. One combined payload per view. Forms subscribe per field. Lookups are async with server search. Line-item grids are virtualised. The long tail is configurable and the high-volume entry screens are hand-built.
**Why.** Per-tenant configuration without slow screens.
**What it means for code.** Build masters and approval forms from metadata. Build high-volume entry screens by hand, with a slot for tenant custom fields. Never send a whole master list to the browser. See [ADR-0013](decisions/0013-schema-driven-screens.md).

### D23: AI

**Decision.** The action registry is exposed as tools (MCP). The agent uses the signed-in user's session and permissions. It proposes, and a person confirms. Metrics are defined once in code, and the assistant never writes free-form SQL. The model gateway `@loomtiq/ai` provides provider adapters, fallback chains per tenant and feature, cost caps, redaction of personal data before a prompt leaves, encrypted provider keys and a usage log. The default model family is Claude.
**Why.** AI-native without losing control.
**What it means for code.** Every model call goes through `@loomtiq/ai`. An agent never has its own super-user. The audit trail marks agent-initiated actions. The agent loop and the MCP server are not built yet; the types are ready.

### D24: Mobile field app

**Decision.** An Expo React Native app, offline-first on SQLite, with append-only capture events and an idempotency key on every event. Every project carries one runtime tag, `runtime:universal`, `runtime:web` or `runtime:server`, and the mobile app imports only universal projects. Decision tables run only on the server. Push notifications are sent only by the server.
**Why.** Factory floors have poor connectivity, and shared code must never drag server or browser code into a phone build.
**What it means for code.** Check the runtime tag before importing across projects. A conflict is captured and shown, never silently overwritten. No server credential ships in an app build. A device that returns to the foreground checks the branch's business date (D35).
**Changed by an ADR.** The app is built in the first product phase with a shared mobile kit: [ADR-0005](decisions/0005-native-expo-field-app.md).

### D25: Performance budgets

**Decision.** At the 75th percentile: largest contentful paint 2.5 s or less, interaction to next paint 200 ms or less, layout shift 0.1 or less. Bundle budgets are enforced in CI, and real-user metrics are collected.
**Why.** Fast is a requirement (principle 8).
**What it means for code.** Keep grid, form and screen code out of the login bundle. A change that breaks a budget doesn't merge.

### D26: Observability

**Decision.** Structured JSON logs with tenant, user and request IDs, and a change-set ID. OpenTelemetry traces. Liveness and readiness probes.
**Why.** Operable from day one.
**What it means for code.** Log with the shared logger, never `console.log`. Never log a secret or personal data.

### D27: Testing

**Decision.** Unit tests, integration tests on a real PostgreSQL, a two-tenant isolation suite that every module passes, fixture tests for the calculations that need them, and Playwright for critical flows.
**Why.** Confidence without manual regression.
**What it means for code.** Name tests after the acceptance case (`#123 TC1`). Test behaviour, not internals (R21). Never weaken a control to make a test pass (root rule 10).

### D28: CI

**Decision.** Lint, typecheck, test and build for affected projects. Migrate, then confirm a second run does nothing. RLS check. Integration tests. Contract drift check. Secret scan. Bundle budget. Accessibility checks.
**Why.** Every rule in this plan is machine-checked.
**What it means for code.** The local gate in the root `AGENTS.md` catches mistakes sooner. CI is the merge gate.

### D29: Hosting

Not used: undecided. loomtiq has not chosen where it runs in production. The open question is Q5 in the [platform plan](platform-plan.md). The delivery model for a shared deployment is in [ADR-0009](decisions/0009-progressive-delivery.md).

### D30: Portals

Not used. loomtiq has no customer or supplier portal in its plan. If one is added, it needs its own ADR.

**Changed by an ADR.** [ADR-0031](decisions/0031-supplier-portal.md) (proposed) adds a supplier portal. A customer portal still needs its own ADR.

### D31: Settings at any org level

**Decision.** Identities are tenant-wide. Attributes that can differ by place are stored per org unit. The nearest level wins, walking up from the active branch to the tenant default. One resolver, `resolveScoped`, gives the answer as of a date. The lowest level always works.
**Why.** Customers differ in policy, not in code.
**What it means for code.** Never write your own lookup. Use `@loomtiq/settings`. The screen shows the effective value and its origin. A user edits rows only inside their own scope. A document snapshots the resolved value (D15).

### D32: Country and locale

**Decision.** Locale, address levels, tax and statutory behaviour are settings and country packs. A pack is a versioned bundle of locale defaults, address levels, validators, tax tables, a chart-of-accounts template and document templates. A check on a country in module code blocks the review.
**Why.** No country is assumed in code.
**What it means for code.** Put country data in a pack, never in module code (root rule 8). Dates and numbers are stored as ISO and shown by the tenant's locale. Phone numbers are stored in E.164. Columns holding personal data are tagged in the schema.
**Changed by an ADR.** Packs live in `packs/` and are data only, validated by schemas that core modules export: [ADR-0002](decisions/0002-tiers-platform-core-editions.md). A tax port and a locale package don't exist yet.

### D33: Migration toolkit

**Decision.** A staged import: upload to a staging schema, map columns (an AI may suggest, a person confirms), validate with the same contract as the screen, dry run, commit in dependency order through the write path as a durable workflow, then reconcile. Codes from the old system are kept in a crosswalk table.
**Why.** Every customer arrives with data.
**What it means for code.** Imports never write tables directly. The audit actor is `integration`. Parse and map with `@loomtiq/migration`.
**Changed by an ADR.** loomtiq doesn't convert data from earlier systems. The toolkit loads masters and opening balances only: [ADR-0006](decisions/0006-greenfield-onboarding.md).

### D34: Notifications

**Decision.** `@loomtiq/notify` routes a message to email, SMS, WhatsApp or push, with templates per tenant and language. A message is sent by a workflow step after the business transaction commits, with an idempotency key. Opt-in and opt-out are recorded per person and channel.
**Why.** A failed send must never roll back the business write.
**What it means for code.** Send through `@loomtiq/notify` only. Check consent first. Retry by error class.

### D35: Time model

**Decision.**

- An instant is `timestamptz` in UTC, from the server clock.
- A business date is a `date` with no time zone. It means the date at the branch, and it is stored when the document is created.
- Each branch has an IANA time zone and an operational-day cut-off.
- A document takes the business date of the branch that issues it.

**Why.** Converting between an instant and a date shifts days for users east of UTC.
**What it means for code.**

- Never derive a business date from an instant on read (root rule 4).
- Never use a JavaScript `Date` for a business date: a date picker returns the plain `YYYY-MM-DD` string.
- Time zones are IANA names, never fixed offsets. Never assume whole-hour offsets.
- Instants travel as ISO 8601 strings with a zone.
- A message never says "today" without working it out in the recipient's zone.
- Test the days with 23 and 25 hours, and a half-hour offset.

### D36: Currency model

**Decision.** Every amount stores the transaction amount and currency, the rate, and the company base amount. A reporting amount is stored when the tenant has a reporting currency. A currency table holds ISO 4217 codes and decimal places. Rate types are spot, period average and closing. The rate is locked at posting. Rounding is a setting, and differences post to a round-off ledger.
**Why.** Exact money across currencies.
**What it means for code.** Use `@loomtiq/money`. Validation rejects more decimals than the currency allows. Rounding happens in one place (`platform/money`), with ties broken by the policy.

### D37: Calendars

**Decision.** A fiscal calendar per company, a display calendar a country pack may add, and a working calendar per branch.
**Why.** Due dates, escalation and service levels use working days.
**What it means for code.** Use `@loomtiq/periods`. The Gregorian calendar is the record. Never hard-code a holiday.

### D38: Configuration lifecycle

Not used. loomtiq has no sandbox and production tenant per customer, and no configuration bundles with a diff. Gradual exposure uses per-tenant feature flags: [ADR-0009](decisions/0009-progressive-delivery.md). Packs are versioned bundles ([ADR-0003](decisions/0003-editions-and-packs-on-main.md)).

### D39: Connectors

**Decision.** One framework for statutory, banking, messaging and device integrations: an outbox row written in the business transaction, durable delivery with an idempotency key, retries by error class, parked failures with an operator screen, and a simulator for tests. Devices connect through Web Serial or a small local agent, and a manual weight entry needs a permission and a reason.
**Why.** Every integration has the same failure modes.
**What it means for code.** Write an adapter. Don't write a new delivery loop.
**Changed by an ADR.** One ERP-neutral connector core with one adapter per ERP: [ADR-0012](decisions/0012-integration-framework.md).

### D40: Documents and printing

**Decision.** Used in part. Every CSV or spreadsheet export neutralises a cell that a spreadsheet would run as a formula, so it shows as text. Numbers and booleans are written unchanged. One helper does this.
**Why.** An export must never run code in a spreadsheet.
**What it means for code.** Every export goes through the helper in `@loomtiq/migration`. When a browser export is built, the helper moves to a `runtime:universal` entry that both sides import. There stays one rule and one implementation.
**Not built yet.** Document templates per country, language and tenant, and server-side PDF. A posted document will always reprint from its stored snapshot.

### D41: Capture and ingestion

Not used. loomtiq has no pipeline that turns photos, PDFs and emails into draft documents. If one is added, it needs its own ADR. The rule it would keep from the original decision is that a capture can only create a draft, never a posted document.
