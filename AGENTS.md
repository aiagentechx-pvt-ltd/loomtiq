# loomtiq

loomtiq is an industry-neutral manufacturing platform. Each industry is an edition built on a shared core: apparel first, then paints. This is an Nx monorepo (pnpm, TypeScript). Stack: NestJS API, React web with Ant Design 6, an Expo field app, PostgreSQL 18 with Drizzle and row-level security, zod contracts.

- `platform/`: technical building blocks. No domain logic. Never imports `core/` or `products/`.
- `core/`: industry-neutral business modules, such as inventory and production.
- `packs/`: industry and country configuration. Data only, never code.
- `products/loomtiq/`: the product: its apps (`apps/api`, `apps/web`, `apps/mobile`), its contracts, and its industry-specific modules in `modules/`, each tagged with its industry. One industry's modules never import another's. An edition (apparel, paints) is configuration: which packs and industry modules are switched on (ADR-0002).
- `tools/`: generators, lint rules and the AI hook scripts.
- `design/`: plans, standards and decisions. Start at [design/README.md](design/README.md). An architecture change needs an ADR and approval from the CTO office.

This layout, and rules 6 and 8 below, follow the tiers in ADR-0002.

Before editing a folder, read the `AGENTS.md` nearest to it. It holds that folder's rules.

## Rules for every change

These apply to people and AI assistants alike. Each one protects something specific, so none is traded for speed.

1. **Tenant isolation is enforced by the database.** A new table has `tenant_id`, forced row-level security from `@loomtiq/tenancy` and the standard columns from `@loomtiq/db`. It passes the two-tenant isolation suite in `@loomtiq/testing`.
2. **One write path.** Every change to data goes through `@loomtiq/write`, so it is permission-checked, validated and audited. Only a module's `infra/` writes that module's tables.
3. **Exact numbers.** Money and quantities are decimal strings. Money travels with its currency (`@loomtiq/money`) and a quantity with its unit (`@loomtiq/quantity`). Never use JavaScript numbers for either.
4. **Dates.** A business date is a plain `YYYY-MM-DD` date at the branch. An instant is stored in UTC. Never derive one from the other when reading.
5. **No raw SQL** outside files named `*.sql-escape.ts`. Those files need review by the CTO office.
6. **Module boundaries.** Import another module only through its `index.ts`. Platform never imports core or an edition, and core never imports an edition.
7. **History never changes.** No deletes on masters and no updates to posted documents. A merged migration is never edited: add a new one.
8. **Nothing about a country, an industry or a client in platform or core code.** It belongs in a pack (data) or an edition module. User-facing text goes through the translation catalogue.
9. **Screens use `@loomtiq/ui` only.** Don't import `antd` directly in core or edition code, and don't override `.ant-*` styles.
   Field-app screens use `@loomtiq/mobile-ui` only, never `react-native` view components outside it, the same way web screens use `@loomtiq/ui`.
10. **Never weaken a control to make a test pass.** Validation at trust boundaries, error handling that prevents data loss, security checks and accessibility are not optional.

11. **Commands are idempotent.** Every command contract has a required `commandId` (a UUIDv7 the client makes once per user intent and reuses on every retry). `platform/write` keeps a receipt in the same transaction: the same id and payload return the stored result; the same id with a different payload fails with `idempotency_conflict`. Connectors derive the id from the external document number ([ADR-0008](design/decisions/0008-idempotent-commands.md)).

Rules proposed in `design/` join this list when their ADR is accepted.

## Who plans, who builds

- **Planner:** Claude Code with the tech lead. Turns an epic into ready tasks and writes the contract. Doesn't implement what it planned.
- **Implementer:** Cursor or Antigravity (or Claude Code), with its developer. Does one ready task.
- **Reviewer:** the `code-reviewer` and `readability-reviewer` agents, then two people. Reviews the branch diff. Never approves its own work.

Details and per-tool setup: [design/ai-coding-tools.md](design/ai-coding-tools.md).

## How to build a task

**The issue is the plan.**

- Start only from a ready issue: one module, a merged contract, the files, a file to copy, acceptance tests (`TC1`…) and what is out of scope. Read it with `gh issue view <number>`. If a field is missing, stop and say which one.
- Before writing code, restate the issue's plan in a few lines (files, functions, tests) and wait for your developer's approval.
- If the issue is wrong, or the work needs another module, a contract change, a shared file or a new dependency: stop, comment on the issue, and wait for the planner. Never re-plan silently.

**Claim and isolate.**

- Before the first change, assign the issue to the GitHub account that will open the pull request and set it to **In progress** on the board. Don't start an issue that is someone else's or already in progress.
- One task, one branch (`feature/123-short-name`), one git worktree, one module. The pull request title starts with the issue number (`#123: …`).
- Agents act under their own developer's GitHub sign-in. Never share or borrow credentials or tokens.
- Never hand-edit a generated file (module list, route list, path aliases). Run the generator.

**The loop.**

1. Run the generator for the skeleton.
2. Write the failing tests for the acceptance cases, named after them (`#123 TC1`).
3. Write the smallest code that passes them. Follow the file the issue says to copy. Reuse before writing.
4. After each edit, fix what the hooks report before moving on.
5. At the end, your developer reads every line and runs the local gate below. Review runs once, on the whole diff.

**Keep it small.**

- Make the smallest change that fully solves the task. No features, options, abstractions, settings or error paths that nothing needs yet.
- Change only what the task needs. No reformatting, renaming or refactoring on the side. Remove what your own change left unused; other problems you notice go in the pull request description or a new issue.
- Write down what you assume. If the task can mean two things, ask. Never settle it silently.
- Finish the job: callers, tests, and the module README (glossary, troubleshooting table) and `AGENTS.md` where the change affects them.

**Never** merge, approve your own work, push to `main`, force-push a shared branch, edit a merged migration or `pnpm-lock.yaml` by hand, or add a dependency without your developer's approval.

## Readability card

Every line meets [design/readability-guide.md](design/readability-guide.md), whoever or whatever wrote it.

- R1 Use the domain's words, one term per concept.
- R2 Names say what a value holds.
- R3 No empty names: not `data`, `tmp`, `obj`, `val`, `info`, `Manager`, `Helper`, `Util`.
- R4 Guards first, return early; nesting at most three levels.
- R5 One function, one job.
- R6 At most three positional parameters; no boolean switches. Constructors are exempt.
- R7 No nested ternaries, no puzzle one-liners.
- R8 No magic values.
- R9 Build only what the task needs.
- R10 Reuse before you write.
- R11 Validate at the edge with zod; trust the types inside.
- R12 Follow the pattern next to you.
- R13 Leave nothing behind: no unused code, debug logs, or TODO without an issue.
- R14 Types state the contract: no `any`, no `as` to quiet the compiler, no `!`.
- R15 Exact values (rules 3 and 4).
- R16 Errors name the thing and the value.
- R17 Never swallow an error; catch only to handle.
- R18 Comments say why, never what.
- R19 Short docs where people look.
- R20 A test name is a behaviour in domain words.
- R21 Test behaviour, not internals.
- R22 Each layer does its job.
- R23 No queries in loops.
- R24 One purpose, reviewable in one sitting.
- R25 The junior test: someone in their first three months could change it safely.

## Screens

Read `platform/ui/DESIGN.md` before building or reviewing a screen. It names the tokens and `--lq-*` variables a screen uses.

- **The kit follows the design.** Where a mockup in `design/screens` shows a component `@loomtiq/ui` lacks, add it to `platform/ui` in its own task and pull request, merged before the screen's (see `platform/ui/AGENTS.md`). Do not use a near-match component in its place, and do not build it inside a module. "The kit has no such component" is not a reason for a screen to differ from its mockup.
- **Values follow the kit.** Where a mockup's colour, radius, type size or table header differs from `platform/ui/DESIGN.md`, the screen uses the kit's value and the difference is reported to the CTO office, which corrects the mockup or records an exception.

- Before using an antd component, query the installed version: `pnpm antd info|doc|demo|token|semantic <Component> --version 6.6.8 --format json`, or use the `antd` MCP tools.
- `node_modules/antd/es/<component>/index.d.ts` is the final word on props.
- `https://ant.design/llms.txt` and `https://ant.design/components/<name>.md` may describe a newer antd.
- The source for this version is at `https://github.com/ant-design/ant-design/tree/6.6.8`.
- When `antd` is bumped in `package.json`, the CLI follows on its own. Update the version in this paragraph and in `.claude/skills/antd/SKILL.md`.

## Before you hand work over

CI is the merge gate. The local gate catches mistakes sooner; it doesn't repeat CI.

Every commit first runs the pre-commit hook: ESLint and Prettier on the staged files (`pnpm install` turns it on; see [tools/README.md](tools/README.md#pre-commit-hook)). Fix what it reports; don't skip it with `--no-verify`. Every push first runs the pre-push hook, which scans the pushed commits for secrets.

```bash
pnpm gate
```

It runs these in order and stops at the first failure: `git fetch origin`, `lint:local`, `typecheck:local`, `test:local`, `build:local`, `db:up` (without Docker: `db:setup:native`), `db:migrate`, `db:migrate:check`, `db:rls:check`, then `pnpm exec nx run <project>:integration-test --skip-nx-cache` for each project the **Integration tests** rule below names.

- The `:local` scripts check only the projects changed since `origin/main`, and they use the Nx cache.
- **Integration tests:** run them only for the projects whose own files you changed, one project at a time and without the cache. Do not run them for every affected project. A change to `@loomtiq/contracts` marks almost every project as affected; CI already covers the full set.
- **`test:local` skips four projects:** `ui`, `schema-grid`, `platform-write` and `workspace-plugin`. Their tests time out or miss speed budgets on a busy machine, and pass when run alone. CI still runs every project.
- One heavy job per machine at a time: a gate, an integration run or a build. Two at once cause timeouts that look like failures.

**After rebasing onto `main`:**

- **No conflicts:** run nothing locally. Push, and let CI check the result.
- **Conflicts:** fix each file by hand. Where both sides added to the same list or block, keep both additions and the shared lines around them. Then, before `git rebase --continue`, run lint, typecheck and unit tests for the projects that own the conflicted files.

Say plainly what you didn't check and any risk the reviewer should know.
