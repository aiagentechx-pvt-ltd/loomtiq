# Operating model: how we decide, build, ship and run loomtiq

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Purpose | The product-company practices loomtiq adopts beyond code standards, with the smallest version that works for our team size and the phase in which each becomes mandatory |
| Read with | [Platform plan](platform-plan.md), [Engineering standards](engineering-standards.md), [ADR-0009 progressive delivery](decisions/0009-progressive-delivery.md), [ADR-0010 enterprise identity](decisions/0010-enterprise-identity.md) |

**Principle: adopt the practice, size the ceremony.** Large product companies (Google, Amazon, Microsoft, Meta, Netflix, Shopify) use these practices because they catch failures cheaply. We take the mechanism, not the bureaucracy. Each practice has a "minimum version" for today and a phase gate where it becomes mandatory. [§8](#8-deliberately-not-now) lists what we leave out, and the trigger that would bring each one in.

Phases refer to the [platform plan roadmap](platform-plan.md#9-roadmap): 0 decide and secure, 1 foundation, 2 core masters, 3 inventory core, 4 apparel floor and pilot, 5 depth and general availability (GA).

## 1. Deciding what to build

| Practice | From | Our minimum version | Mandatory from | Enforced by |
| --- | --- | --- | --- | --- |
| **Working backwards (PR/FAQ)** | Amazon | A PR/FAQ of 2 pages at most for each edition and each major capability. It is a press release written to the factory user ("a cutting supervisor can…"), plus the 5–10 hardest customer and internal questions. Written before any design doc. | Phase 0: apparel edition, inventory core, field app | No design doc is reviewed without a linked PR/FAQ |
| **Design docs** | Google | The [design doc template](templates/design-doc.md). Required for a new module, a cross-module change, a change to a table's shape, a new external integration, or anything touching tenancy, auth or money. Review is asynchronous first, with one 30-minute review at most. | Phase 1 | PR template asks for the design-doc link; the CTO office approves |
| **ADRs** | Common practice | For hard-to-reverse choices only (already in place) | Now | `design/decisions/` |
| **API review** | Google API Improvement Proposals | Every new or changed contract is checked against [engineering standards §9](engineering-standards.md#9-api-design) by the API owner of that module | Phase 1 | CODEOWNERS on `contracts/` |
| **Threat model** | Microsoft STRIDE | A STRIDE table in every design doc that touches auth, tenancy, files, integrations, devices or money | Phase 1 | Design-doc template; security review for those areas |

## 2. Building

| Practice | From | Our minimum version | Mandatory from | Enforced by |
| --- | --- | --- | --- | --- |
| **Prevent sloppy code while it is written** | Our response to AI-assisted development | Small module context, generators for structure, a reference module, tests first, and hooks in each AI tool (Claude Code, Cursor, Antigravity) that lint and type-check each file as it is written and block "done" until checks pass ([AI-assisted development](ai-assisted-development.md), [AI coding tools](ai-coding-tools.md)) | Phase 1 | Hook registrations per tool, editor settings, pre-commit, CI |
| **Parallel development at scale** | Shopify, Google (monorepo practice) | Module ownership, contracts first, one task per branch and worktree, no hand-edited hotspot files, merge queue, affected-only CI ([development at scale](development-at-scale.md)) | Phase 1 | Generators, board rules, merge queue |
| **Two-key review: owner plus readability** | Google readability | Every PR needs a code-owner approval and a readability approval. Readability approvers are certified through shadow reviews and mentoring, which trains juniors ([readability programme](readability.md), [guide](readability-guide.md)) | Phase 1 | GitHub ruleset (required reviewer rule) |
| **Small changes, fast reviews** | Google engineering practices | A PR does one thing and is small enough to review in one sitting. Our limit: about 400 changed lines, excluding generated files and lockfiles; larger work is split into stacked PRs. The first reviewer response comes within one working day. Google's guide asks for small changes and for response speed measured per reviewer. The number is ours. | Phase 1 | PR size label and CI warning; review response time reported weekly |
| **Trunk-based development with flags** | Google, Meta | Already decided ([ADR-0007](decisions/0007-versioning-and-release.md)). Each flag's **definition** (key, owner, expiry date, default) is declared in code in its module's flag registry. Its per-tenant **values** live in `platform/settings` ([ADR-0009](decisions/0009-progressive-delivery.md)). An expired definition fails CI until the flag is removed or renewed. | Phase 1 | Lint on the flag registries |
| **Enforced modularity** | Shopify (Packwerk) | Nx boundaries enforce both **dependency** (who may import whom) and **privacy** (only `index.ts` is public). Each module owns its tables and no other module touches them, which is Shopify's later "models stay in their component" rule. Greenfield means **zero violations and no baseline file**. | Phase 1 | Lint plus the CI architecture test |
| **Test sizes and flaky tests** | Google | Small (no I/O, milliseconds), medium (one module with real PostgreSQL through Testcontainers), large (end-to-end). A flaky test is quarantined within one working day with an issue, and fixed or deleted within two weeks. CI never silently retries until green. | Phase 1 | Flake report in CI; quarantine list reviewed weekly |
| **Paved road** | Netflix, Spotify | The module generator, the templates and `platform/` are the supported path. Going off it needs a design doc. | Phase 1 | Generator plus review |
| **AI-assisted development guardrails** | Our response to DORA 2025 | DORA's 2025 research associates AI adoption with rising delivery instability. We keep the guardrails already in AGENTS.md: claim the issue first, small PRs, tests with every change, the code-reviewer agent, human approval, never weaken a control. We watch the **rework rate** ([§6](#6-measuring)) to see whether they hold. | Now | AGENTS.md, PR review |

## 3. Shipping

The full decision is [ADR-0009](decisions/0009-progressive-delivery.md). In short:

| Practice | From | Our minimum version | Mandatory from |
| --- | --- | --- | --- |
| **Build once, promote the digest** | Common practice (already in place) | The same image goes dev → rc → alpha → production | Phase 1 |
| **Progressive delivery** | Google, Amazon, Meta | Production is one shared deployment, so **every tenant runs the same binary**. Gradual exposure therefore comes from **per-tenant feature-flag rings**: ring 0 internal and demo tenants, ring 1 the pilot factory, ring 2 a few tenants, ring 3 everyone. Each ring bakes for at least one full production shift plus 24 hours. Every flag has a kill switch. Once hosting supports it, a traffic-percentage canary of the new binary runs before full rollout, with automatic rollback on error-budget burn. | Phase 4 (rings), hosting decision (canary) |
| **Safe schema changes** | Common practice | Expand, then migrate, then contract, never in the same release. Old and new binaries must both work against the schema during a rollout. | Phase 1 |
| **Change windows set by the factory** | Our domain | No production deploy in the first or last hour of a shift in any ring-1-or-later tenant's time zone. A freeze runs 48 hours before a pilot client's buyer shipment cut-off. Emergency fixes need incident-commander approval. With three-shift factories across time zones, the safe window can get very short, so the platform team publishes a computed daily deploy window from the active tenants' shift calendars, and revisits the rule if the window drops below one hour. | Phase 4 |
| **Mobile rollout by factory** | Our domain | EAS builds, distributed per client through its channel (managed Google Play or the client's device management). Rings run per factory. The server's minimum-version setting stops a bad build from syncing; a fix ships as a higher version, because apps can't be downgraded. | Phase 3 |

## 4. Running

### 4.1 Service level objectives (SLOs) per user journey

**Where these come from.** SLOs follow the Google SRE books. They measure what a factory user experiences, not individual endpoints. The window is 28 days, and the error budget is 1 − target.

| Journey | Indicator | Target |
| --- | --- | --- |
| Scan accepted on the device | Local validation and queueing, measured on the device | 99.9% within 300 ms on the reference device |
| Scan reaches the server | Queued command accepted by the API within 2 minutes of the device being online | 99.5% |
| Stock movement posted | API requests that succeed (excluding the user's own 4xx) and finish within 150 ms ([inventory §4.2](inventory-design.md#42-service-levels-and-design-volumes)) | 99.9% succeed; 95% within latency |
| GRN of up to 500 lines posted | Succeeds within 2 s | 99% |
| Carton label printed | From "pack confirmed" to the label sent to the printer, within 5 s | 99% |
| Sign-in | Successful sign-ins over all attempts with valid credentials | 99.9% |
| Office screen loads | Largest Contentful Paint at the 75th percentile | ≤ 2.5 s |
| **Stock correctness** | Ledger vs balance drift ([inventory I1–I2](inventory-design.md#11-correctness-strategy)) | **Zero.** Not budgeted: any drift is a Sev2 incident |

**Error budget policy.** The Google SRE workbook publishes a pattern we follow in our own words:

- While a journey's 28-day budget is exhausted, the owning team ships only reliability fixes for that journey.
- If the budget is exhausted twice in a quarter, the team runs a reliability sprint, agreed with the CTO office.

**Alerting** follows the workbook's multiwindow, multi-burn-rate method (chapter 5):

- Page when the budget burns at 14.4× over 1 hour (checked again over 5 minutes), or at 6× over 6 hours (checked again over 30 minutes).
- Slower burns open a ticket instead of paging; see the workbook for that tier.

Every service also shows the four golden signals: latency, traffic, errors and saturation.

### 4.2 Static stability: the floor keeps working when the cloud does not

**Where this comes from.** AWS's Builders' Library calls it static stability: a system stays up through an impairment without needing to change anything at that moment. For a factory, that means scanning never stops:

- The offline queue holds at least 8 hours of scans ([ADR-0005](decisions/0005-native-expo-field-app.md)).
- Labels that must be printed offline (bundle and carton IDs) use identifier ranges leased to the device in advance. These ranges are not gapless. Legal document numbers stay server-issued and gapless.
- The game days in §4.5 test this every six months.

### 4.3 Readiness reviews

**Where this comes from.** AWS calls them Operational Readiness Reviews; Google calls them Production Readiness Reviews. The owning team certifies itself against a short checklist, and the CTO office spot-checks. AWS suggests starting with about 30 items. Ours, version 1:

- SLOs defined, dashboards live, burn-rate alerts routed to an on-call person
- Runbooks for the top five failure modes, each tried at least once
- Backups restore-tested within the last quarter
- Threat model reviewed; no open critical or high findings
- Load test at the design volumes passed
- Rollback tested; feature flags and kill switches in place
- Per-tenant rate limits and job quotas set
- Logs carry correlation IDs; no personal data or secrets in logs
- Support handover: who answers the factory, in which language, at what hours
- Data export and deletion per tenant work
- Dependencies' failure behaviour known (IAM down, database failover, printer offline, scanner offline)

**When:** before the pilot go-live, before each new edition or client tier, and once a year.

### 4.4 Incidents and on-call

**Severity**, defined by factory impact:

| Severity | Meaning | Response |
| --- | --- | --- |
| Sev1 | A factory can't scan, pack or ship; or a tenant's data is exposed | Page now; incident commander; client updates every 30 minutes |
| Sev2 | A factory is degraded, or stock data is incorrect (any drift) | Page in business and shift hours; updates every 2 hours |
| Sev3 | A minor or single-user issue with a workaround | Ticket; next working day |
| Sev4 | Cosmetic | Backlog |

- **On-call:** the team that owns a module is on call for it once it is in production ("you build it, you run it", Amazon). Coverage follows the pilot factories' shifts, not 24×7, until clients need more.
- **Postmortems:** a blameless postmortem (Amazon's Correction of Errors, Google's postmortem culture) follows every Sev1 and Sev2, within 5 working days, using [the template](templates/postmortem.md). Action items become issues with owners and due dates. They are reviewed monthly until closed.

### 4.5 Disaster recovery and game days

**First-release targets:**

- RPO: 5 minutes or less (point-in-time recovery).
- RTO: 4 hours or less. Tighter targets follow client contracts.

**Exercises:**

- A restore test into a scratch environment every quarter.
- A game day twice a year, in staging. It covers database failover, an IAM outage, a lost network at a factory (offline floor), a printer outage and a bad release rolled back.

### 4.6 Noisy neighbours

**The risk.** One shared deployment means one tenant can slow everyone else.

**Controls from Phase 3:**

- per-tenant API rate limits;
- per-tenant concurrency limits on workflows and imports;
- heavy reports on the reporting replica;
- statement timeouts per database role ([technical plan](technical-plan.md) D6).

Cells and shuffle sharding wait for a trigger (§8).

## 5. Securing

| Practice | From | Our minimum version | Mandatory from |
| --- | --- | --- | --- |
| **Threat modelling** | Microsoft STRIDE | In design docs (§1); the inventory model is in [inventory §13.1](inventory-design.md#131-threat-model-stride) | Phase 1 |
| **Build provenance** | SLSA (current spec v1.2) | **Build L2**: signed provenance, generated by the hosted CI platform, for every image | Phase 1. L3 (hardened builder) is in §8 |
| **Repository hygiene score** | OpenSSF Scorecard | Run Scorecard in CI. Target 8/10 or better by GA, with these checks fully met: Branch-Protection, Pinned-Dependencies (actions and images pinned by hash), Token-Permissions (read-only default CI token), Dangerous-Workflow | Phase 1 (measure), GA (target) |
| **Enterprise readiness** | What enterprise SaaS sells with | SSO for office users (SAML 2.0 and OIDC federation), SCIM user provisioning, per-tenant audit-log export, per-tenant data export and deletion ([ADR-0010](decisions/0010-enterprise-identity.md)). Brand and retailer supplier audits ask for these. | Phase 4 |
| **Certification readiness** | SOC 2 Type II / ISO/IEC 27001 | Collect evidence from day one: reviews, scans, access reviews, incident records, change approvals. A formal audit happens when a contract requires it (§8). | Phase 3 (evidence) |
| **Third-party penetration test** | Common practice | Before GA; critical and high findings fixed before launch | Phase 5 |
| **Security champion** | Microsoft SDL, Google | One per team, who reviews the threat-model sections and owns that team's open findings | Phase 2 |
| **Production access review** | Common practice | Quarterly. Access is just-in-time where the platform allows it | Phase 4 |

## 6. Measuring

| What | Metric | Use |
| --- | --- | --- |
| **Delivery (DORA)** | deployment frequency, change lead time, change fail rate, failed-deployment recovery time, deployment rework rate (added in 2024) | Trends per team, computed from GitHub, deploy and incident data. **No "elite" targets**: DORA's 2025 report dropped fixed performance tiers, so we compare ourselves with our own past. |
| **Product** | One north-star metric per edition. Apparel: share of factory output scanned in loomtiq within the same shift. Input metrics: weekly active floor users, scans per day, sync failures, days to onboard a factory | Reviewed monthly with product |
| **Reliability** | SLO attainment and error budget left, per journey | Weekly operations review |
| **Cost** | Cloud cost per tenant and per factory per month; budget alerts | From the first production tenant |
| **AMS** | Tickets per module, share resolved without an engineer, repeat root causes, data fixes needing an engineer, AMS effort per factory ([AI-assisted development §4](ai-assisted-development.md#4-designed-for-ams-and-slas-supportability-rules)) | Monthly, with the SLO review |
| **AI spend** | Model spend per merged pull request, beside the rework rate | Monthly. Rising spend without falling rework means the development-time controls need fixing |
| **Developer experience** | CI time for affected checks (target p50 under 15 minutes), local gate time, PR review response time | Monthly; platform team owns |

Product analytics events are versioned contracts, like API contracts. They carry no personal data.

## 7. Teams

- **Teams own modules end to end:** code, data, SLOs and on-call. CODEOWNERS maps every module to one team. Team Topologies calls these stream-aligned teams.
- **A platform team treats `platform/` and `mobile-kit` as products.** That means documentation, the generator, upgrade guides and response times for internal users.
- **Each edition has a single-threaded owner** (Amazon): one person whose only job is that edition's outcome.
- **Architecture review:** the CTO office reviews asynchronously first, and holds one 30-minute weekly slot for designs that need discussion.

## 8. Deliberately not now

Each of these is a good practice at larger scale. Each has a trigger that brings it in, through an ADR.

| Not now | Why not yet | Trigger |
| --- | --- | --- |
| Extracting microservices | The modular monolith gives boundaries without distributed transactions ([inventory §15](inventory-design.md#15-alternatives-considered)) | A module needs scaling or a release cadence the monolith measurably can't give |
| Cells and shuffle sharding (AWS) | One shared deployment is simpler to run while the tenant count is small | The first noisy-neighbour Sev2, a data-residency requirement, or more than 50 tenants |
| A different binary version per tenant (per-tenant canary) | Needs cells or dedicated instances | Same as cells |
| Multi-region active-active | Single region plus point-in-time recovery meets the first-release RTO | A client contract needs a tighter RTO or RPO |
| SLSA Build L3 | L2 covers tampering after the build; L3 needs a hardened builder | A client or regulator asks, or after L2 has run for two quarters |
| Formal SOC 2 or ISO 27001 audit | Expensive before there is revenue to protect; evidence is collected anyway | The first contract that requires it |
| Bug bounty | A public programme needs mature triage | After GA, once pen-test findings are closed |
| Developer portal (Backstage) | The README and AGENTS.md per module are enough at our size | More than 5 teams or more than 40 modules |
| Chaos engineering in production | Game days in staging come first | SLOs met for two straight quarters |

## 9. Sources

- Amazon: [Working Backwards and the PR/FAQ](https://www.aboutamazon.com/news/workplace/an-insider-look-at-amazons-culture-and-processes)
- AWS: [Operational Readiness Reviews](https://docs.aws.amazon.com/wellarchitected/latest/operational-readiness-reviews/wa-operational-readiness-reviews.html) and [OPS07-BP02](https://docs.aws.amazon.com/wellarchitected/latest/framework/ops_ready_to_support_const_orr.html)
- AWS Builders' Library: [Static stability using Availability Zones](https://aws.amazon.com/builders-library/static-stability-using-availability-zones) and [Workload isolation using shuffle sharding](https://aws.amazon.com/builders-library/workload-isolation-using-shuffle-sharding)
- Google SRE workbook: [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/)
- Google engineering practices: [Small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html) and [Speed of code reviews](https://google.github.io/eng-practices/review/reviewer/speed.html)
- Google: [API Improvement Proposals](https://google.aip.dev/) and [AIP-121 resource-oriented design](https://google.aip.dev/121)
- Shopify: [Deconstructing the monolith](https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity), [Enforcing modularity with Packwerk](https://shopify.engineering/enforcing-modularity-rails-apps-packwerk) and [Under deconstruction: the state of Shopify's monolith](https://shopify.engineering/shopify-monolith)
- DORA: [metrics history](https://dora.dev/guides/dora-metrics/history/) and the [RedMonk summary of the 2025 report](https://redmonk.com/rstephens/2025/12/18/dora2025/)
- SLSA: [security levels (v1.1, which names v1.2 as current)](https://slsa.dev/spec/v1.1/levels)
- OpenSSF: [Scorecard checks](https://github.com/ossf/scorecard/blob/main/docs/checks.md)

Not re-checked and taken from general knowledge: Microsoft STRIDE and SDL, Team Topologies, Netflix's paved road. Check them before quoting externally.
