# Development at scale: many developers and agents in parallel

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Goal | The plan can be executed by many developers and AI agents at once, without conflicts or drift, while the code stays readable and maintainable |
| Read with | [AI-assisted development](ai-assisted-development.md), [Readability programme](readability.md), [Platform plan §9](platform-plan.md#9-roadmap) |

## 1. Priorities

When two good things conflict, decide in this order:

1. **The fixed controls are not traded at all**: tenant isolation, exact quantities and money, the single write path, security, and history that never changes (AGENTS.md). They are constraints, not priorities.
2. **Joint first priority: readability and maintainability, together with scalability.**
   - Readability and maintainability: a junior can change it safely (R25).
   - Scalability: of the system (more tenants and data) and of how we build it (more developers and agents in parallel).
3. **Delivery speed** comes after both.

**Tie-break between readability and scalability:**

- **Measured scalability wins.** A need backed by a number (design volumes, a load test, the M0 spike) justifies extra complexity. That complexity is kept in one reviewed place with a why-comment, for example `posting.sql-escape.ts` or striped balances.
- **Unmeasured scalability loses to readability.** Code written "for scale" with no number behind it is speculative code, which R9 forbids.

A change that is faster to ship but harder to read, or that won't scale to a measured need, is not done.

## 2. What makes parallel work safe

| Mechanism | What it prevents | How |
| --- | --- | --- |
| **One module, one owner, one schema** | Two agents changing the same code differently | Modules talk only through `index.ts` and events ([ADR-0002](decisions/0002-tiers-platform-core-editions.md)); an agent works inside one module (module `AGENTS.md`) |
| **Contracts first** | API and screen work blocking each other | The zod contract is merged first; then the API task and the screen task run in parallel against it (as the repository already does) |
| **One task = one issue = one branch = one worktree** | Agents overwriting each other's files on one machine | Each task is claimed on the board before work starts (repository rule). Each agent runs in its own git worktree, named `feature/<issue>-<slug>` |
| **No hand-edited hotspots** | Merge conflicts in files every task touches (§4) | Per-module files and generators instead of central lists |
| **Merge queue and affected CI** | A green PR that breaks `main` once merged with another | PRs merge through a queue that re-tests against the latest `main`; CI checks only affected projects (Nx) |

## 3. Breaking the plan into parallel work

- **Shape.** Each roadmap phase becomes epics per module. Each epic becomes tasks with explicit dependencies, a small graph on the project board. A developer or agent picks only tasks whose dependencies are done.
- **A task is ready when:**
  - it names one module;
  - its contract section exists;
  - for a screen, its design exists (repository rule);
  - its acceptance tests are listed (`#123 TC1…`);
  - it fits in about a day of work and about 400 changed lines.
- **A task is done when:**
  - the development-time hooks pass;
  - both review keys approve;
  - the module README glossary, troubleshooting table and `AGENTS.md` are updated where the change affects them;
  - it is merged through the queue.
- **Parallelism limits:**
  - at most 2 open tasks per module that touch the same layer, unless the module owner splits the files;
  - at most **one open schema-changing task per module**, so two tasks never write the same migration number or drizzle-kit journal;
  - **agents per machine are capped.** Start with 3 and adjust to the hardware and team size (Q10);
  - **one heavy job per machine at a time** (repository rule). The hook scripts take a machine-wide lock for the type check and tests, so parallel agents queue for it instead of timing out. A timeout would look like a failure and trip the Stop-hook retry;
  - a worktree links the install of the main checkout when the lockfiles match (`pnpm worktree:link`, see [tools/README.md](../tools/README.md#worktrees)). Otherwise it needs its own `node_modules`, and pnpm's shared content store keeps that cheap.

## 4. Hotspots: shared files and how we remove them

Central files that every task edits turn parallel work into merge conflicts. We design them out in Phase 1:

| Hotspot | Fix |
| --- | --- |
| API `AppModule` imports | Each module exports its Nest module from `index.ts`. The product's module list is a generated file, rebuilt by the generator, never hand-edited, so a conflict is fixed by re-running the generator |
| Web route registry and navigation | One route file per module, collected by the same generated list |
| `tsconfig.base.json` path aliases | Written only by the generator, in sorted order |
| ESLint boundary rules | Driven by Nx tags, so a new module needs no lint edit |
| Translation catalogue | One catalogue file per module, merged at build time |
| Permission catalogue | Each module declares its own permissions, merged at boot (the shared `PermissionCatalogue` registry) |
| Migration numbering | Migrations live per module (as today), so two modules never compete for a number. Within a module, only one schema-changing task is open at a time (§3), and the `migration` generator assigns the number at rebase. The merge queue catches anything left |
| Root `AGENTS.md` and design docs | Changed only by their owners. Module rules go in the module `AGENTS.md` |

**Guarding the generated files.** The PreToolUse hook refuses hand edits to the generated module list, route list and path aliases, and to the per-module pointer files for the AI tools (module `CLAUDE.md` and `.agents/rules/<tier>-<module>.md`, [AI coding tools §2](ai-coding-tools.md#2-one-set-of-rules-read-by-every-tool)). CI regenerates them all and fails on any difference.

## 5. How agents execute the plan

| Role | Who | Does |
| --- | --- | --- |
| Planner | A tech lead with Claude Code's `task-planner` agent | Breaks an epic into ready tasks (§3), writes or reviews the contract, sets dependencies. The issue is the plan ([AI coding tools §3](ai-coding-tools.md#3-the-handoff-the-issue-is-the-plan)) |
| Implementer | One agent per task, with its developer, in its own worktree: Cursor by default, or Antigravity or Claude Code | Follows the loop in [AI-assisted development C4](ai-assisted-development.md#c4-small-tasks-tests-first-one-loop); hooks keep each file clean as it is written |
| Reviewers | Claude Code's `code-reviewer` and `readability-reviewer` agents, then the two human keys | Correctness and AGENTS.md rules; readability by rule ID; the domain and the junior test |
| Integrator | The merge queue | Re-tests each PR against the latest `main` before merging |

Every agent acts under its own developer's GitHub sign-in (repository rule). An agent never merges, and never approves its own work.

## 6. CI that keeps up

- **Nx affected.** Only changed projects and their dependents are checked. The cache is local for now. A shared remote cache is added when the CI time target is missed.
- **Speed budget.** Affected checks in under 15 minutes at the median ([operating model §6](operating-model.md#6-measuring)). Above that, shard tests across runners before adding anything else.
- **Merge queue.** GitHub merge queue on `main`. Its availability for private repositories depends on the GitHub plan (open question Q1), so check this when the org is set up. If the plan doesn't include it, the fallback is the ruleset rule "require branches to be up to date before merging". It merges one PR at a time but still keeps `main` green.
- **Flaky tests** are quarantined within a day ([operating model §2](operating-model.md#2-building)). A flaky suite blocks every parallel PR at once.

## 7. Code that scales at runtime

Our scalability rules are already set elsewhere. They are listed here so every task checks against them:

- **Stateless processes.** The API keeps no state between requests and scales horizontally. Long work runs as durable workflows (`platform/jobs`).
- **Measured volumes.** Design volumes and service levels are written down and load-tested ([inventory §4.2](inventory-design.md#42-service-levels-and-design-volumes)). Performance budgets run in CI ([technical plan](technical-plan.md) D25).
- **Database.**
  - large tables are partitioned;
  - hot rows are avoided, for example with striped balances;
  - every list is paginated by cursor ([engineering standards §9](engineering-standards.md#9-api-design));
  - there are no queries in loops (R23).
- **Reporting** runs on read models and a replica, never on the write path.
- **Tenants** are protected from each other by per-tenant quotas. Cells come in when their trigger is met ([operating model §8](operating-model.md#8-deliberately-not-now)).

## 8. Measures

| Measure | Healthy |
| --- | --- |
| PR cycle time (opened to merged), median | Under 2 working days |
| Merge conflicts per 10 merged PRs | Falling. A rise points to a new hotspot |
| CI queue plus run time for affected checks, median | Under 15 minutes |
| Tasks blocked on a dependency or contract | Under 20% of open tasks |
| Duplicate helpers found across modules (R10) | Consolidated by the platform team each month |
| Deployment rework rate and readability `must` comments per PR | Falling as more people and agents join. If they rise with headcount, slow intake and fix layer 0 first |
