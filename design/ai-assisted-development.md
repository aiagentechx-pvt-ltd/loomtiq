# Building with AI assistants: stop sloppy code where it is written

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Goal | Code that AI assistants help write is right the first time: readable, small, consistent, and maintainable by junior engineers. This avoids paying for the same work twice (generate, then review, then rewrite), lowers AMS (application maintenance and support) cost, and keeps the service levels. |
| Read with | [Readability guide](readability-guide.md) (the rules), [Readability programme](readability.md) (the review backstops), [Operating model](operating-model.md) |

## 1. Why prevention, not review

Sloppy code costs more the later it is caught:

| Where it is caught | What it costs |
| --- | --- |
| **While the AI writes the file** (a hook runs lint and the type check and returns the errors) | Seconds, and a few hundred tokens to fix one file |
| At commit (the pre-commit hook) | A minute, plus a fix round |
| In AI review of the pull request | Tokens to read the whole diff, plus a rewrite round |
| In human review | Hours of senior time, plus a rewrite, plus a second review |
| **In production** | AMS tickets, incidents, data fixes, missed SLAs, and the next developer who can't understand it |

**The principle.** Catch a problem at the cheapest point. Deterministic tools (lint, types, tests) come before models, and models come before people. The review layers in [the readability programme](readability.md) stay, as backstops. With the controls below working, they should find little.

## 2. Development-time controls

Six controls apply while code is being written, by an AI assistant or by a person.

### C1. The AI reads the right, small context before it writes

- **Root rules.** Every tool reads the same `AGENTS.md`: Cursor and Antigravity directly, and Claude Code through a one-line `CLAUDE.md` that imports it ([AI coding tools §2](ai-coding-tools.md#2-one-set-of-rules-read-by-every-tool)). `AGENTS.md` stays short, because the agent loads it into every session and long context costs tokens on every turn. It contains:
  - the repository rules;
  - a **readability card**: the 25 rule names from [the guide](readability-guide.md), one line each, with a link to the full guide;
  - the development loop from C4.
- **Module rules.** Every module has an `AGENTS.md` generated from the template in §7. It says:
  - what the module owns, and which words its glossary uses;
  - where each kind of code goes (domain, application, infra, api, ui);
  - **which existing file to copy** for each common task;
  - what never belongs in this module.

  An agent working on one module reads only that module's files ("Work only in this module"). That keeps context, and tokens, small. The generator also writes the small pointer files that make Claude Code and Antigravity load the module's `AGENTS.md`.

### C2. Structure is generated, not written

Boilerplate is where AI tools invent things: new folder layouts, new error styles, extra layers. We don't let them write it. **Nx generators** in `tools/workspace-plugin` produce it deterministically, at no token cost.

| Generator | Produces |
| --- | --- |
| `module` | The full module skeleton (extended for the core and edition tiers) |
| `command` | zod contract with `commandId`, permission key, application handler, controller route under `/v1`, test file with the acceptance cases as pending tests |
| `query` | Contract, repository method, route, test |
| `screen` | Route registry entry, screen composed from `platform/ui`, API client hook, test |
| `migration` | A new forward-only migration file, named and numbered |

The assistant then fills in **only the business logic** inside a skeleton that already follows the rules (R12, R22).

**Contracts come first.** The zod contract is written and reviewed before the handler, so shapes are never improvised.

### C3. A reference module to copy

One module is kept as the **reference implementation**: the inventory receive and transfer flow, once built. Its readability is owned by the readability approvers and kept to the guide at all times. Module `AGENTS.md` files point to its files as the examples to copy. Juniors learn from it, and assistants imitate it. Imitating a good example works better than following rules alone.

### C4. Small tasks, tests first, one loop

Every task starts from an issue with acceptance criteria and numbered test cases (the story template: `#123 TC1`). The loop, written into `AGENTS.md`:

0. **Claim and isolate.** Claim the issue, then work in its own branch and git worktree, inside one module. Never hand-edit a shared hotspot file ([development at scale §2](development-at-scale.md#2-what-makes-parallel-work-safe)).
1. **Restate the plan.** The ready issue is the plan, written by the planner ([AI coding tools §3](ai-coding-tools.md#3-the-handoff-the-issue-is-the-plan)). The implementer restates it in a few lines (files, functions, tests) and waits for approval: plan mode in Claude Code and Cursor, Always Ask in Antigravity. If the issue is wrong, it stops and comments on the issue.
2. **Generate the skeleton** (C2).
3. **Write the failing tests** for the acceptance cases.
4. **Write the smallest code** that passes them. No extra options or abstractions (R9). Reuse before writing (R10).
5. **Hooks check every edit** (C5). Fix what they report before moving on.
6. **Review once, at the end.** In Claude Code, the `code-reviewer` and `readability-reviewer` agents review the branch diff, whichever tool wrote it. Not after every step, which would burn tokens.

**Prompts that produce sloppy code are discouraged:**

- "write the whole module";
- "make it robust", which produces defensive noise;
- "add error handling everywhere";
- "make it flexible / future-proof", which produces speculative code.

The `AGENTS.md` loop replaces them.

### C5. Hooks: the machine checks every file as it is written

Claude Code, Cursor and Antigravity all run commands, called hooks, on agent events. The same scripts run in all three, through a small adapter per tool. This section uses Claude Code's event names. [AI coding tools §5 and §6](ai-coding-tools.md#5-what-each-tool-can-enforce) show what each tool can do and how each one registers the scripts.

- A `PostToolUse` hook on `Edit|Write` that exits with code 2 sends its error output back to Claude, which fixes the problem in the same turn.
- A `Stop` hook that exits with code 2 keeps Claude working until it passes.

The registrations live in the repository (`.claude/settings.json`, `.cursor/hooks.json`, `.agents/hooks.json`), so every developer's assistant behaves the same way.

| Hook | Runs | Purpose |
| --- | --- | --- |
| `PostToolUse` on `Edit\|Write` | ESLint (with the readability rules) and Prettier on **the edited file only**, using the ESLint cache | Slop rejected while the file is being written: long functions, deep nesting, `any`, `!`, empty names, nested ternaries, console logs |
| `PreToolUse` on `Edit\|Write` | Refuses edits to a migration that is already merged, to `pnpm-lock.yaml`, and to generated files (module list, route list, path aliases, the per-module pointer files for the AI tools) | History never changes; dependencies need a decision; generated files are regenerated, never hand-edited ([development at scale §4](development-at-scale.md#4-hotspots-shared-files-and-how-we-remove-them)) |
| `Stop` | Type check of the affected projects; tests related to the changed files (`vitest related --run`); knip and jscpd on the changed files | The assistant can't say "done" while the change fails |
| Permissions | `pnpm add` and `pnpm remove` need the developer's approval | New dependencies are a human decision (R10) |

**Rules the hook scripts must follow**, so the hooks prevent rework instead of causing it:

- **Only new violations.** The scripts use the same existing-code baseline as CI ([readability §4](readability.md#4-layer-1-what-ci-checks)). They report only violations the current edit introduced. Changing one line in an old 500-line file never returns that file's old problems as "must fix", which would force drive-by refactors (R24).
- **Only code.** Markdown, JSON, YAML and generated files are skipped, so editing design documents never triggers a hook.
- **A Stop hook can't loop.** When Claude Code is already continuing because of an earlier Stop block, the hook input says so (`stop_hook_active`). Then the script reports the remaining findings and lets the assistant stop, instead of blocking again. Cursor and Antigravity signal retries differently, and their adapters handle it ([AI coding tools §6](ai-coding-tools.md#6-hook-scripts-one-set-three-registrations)). A failure the assistant can't fix (a flaky test, no local database) ends with a clear report, not an endless loop.
- **Only fast, local checks.** The Stop hook runs small (unit) tests related to the changed files, and fails only on findings in changed files. Integration tests that need PostgreSQL or Docker run in the pre-push hook and CI.
- **About 60 seconds at most** for the Stop hook. Anything slower moves to pre-push and CI.
- **One heavy check per machine.** The type check and tests take a machine-wide lock, so several agents working in parallel worktrees queue instead of overloading the machine ([development at scale §3](development-at-scale.md#3-breaking-the-plan-into-parallel-work)).
- **Field names checked when the scripts are written.** The input fields (`stop_hook_active`, the edited file path) are confirmed against the hooks reference.

```jsonc
// .claude/settings.json (add in Phase 1, once the scripts exist)
{
  "model": "sonnet",
  "advisorModel": "opus",
  "permissions": { "ask": ["Bash(pnpm add:*)", "Bash(pnpm remove:*)"] },
  "hooks": {
    "PreToolUse":  [{ "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": "node tools/ai-hooks/guard-protected-files.mjs --tool=claude" }] }],
    "PostToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": "node tools/ai-hooks/lint-edited-file.mjs --tool=claude" }] }],
    "Stop":        [{ "hooks": [{ "type": "command", "command": "node tools/ai-hooks/check-changed.mjs --tool=claude" }] }]
  }
}
```

**What each script does.** Each one reads the hook's JSON from standard input and finds the edited file or the changed set. It runs the deterministic tool, prints only the findings with their rule IDs, and exits with code 2 if any finding must be fixed.

**Don't add this file before the scripts exist.** Until ESLint and the scripts exist, every edit would fail the hook, including edits to these design documents.

**The guarantee doesn't depend on the tool.** Tool hooks give feedback sooner, and their strength differs by tool. The same checks also run, whoever or whatever wrote the code:

- in the editor: ESLint and TypeScript errors inline, format on save;
- in the pre-commit hook (`.githooks/pre-commit`, staged files) and the pre-push hook (`.githooks/pre-push`, a secret scan so far);
- in CI.

No route skips the lint, type and test checks: CI repeats them. Formatting is the exception: it is checked only in the editor and the pre-commit hook, so `git commit --no-verify` skips it.

### C6. Spend tokens where they buy quality

- **Models.** In Claude Code, the default model is Sonnet with Opus as advisor (the repository's setting), and the `task-planner` agent runs on Opus. Use the advisor before choosing an approach and before declaring a task done, not on every step. Implementers in Cursor and Antigravity use one agreed model per tool ([AI coding tools §8](ai-coding-tools.md#8-cost)).
- **Small sessions.** One task per session. Clear the context between tasks. Point the assistant at files instead of pasting them. Stay inside one module (C1).
- **Free checks first.** Lint, types and tests in hooks cost no model tokens beyond reading the error. The AI readability review runs once per pull request ([readability programme §5](readability.md#5-layer-2-the-ai-readability-reviewer)).
- **Measure it.** Track model spend per merged pull request, across every tool, and the rework rate ([operating model §6](operating-model.md#6-measuring)). If spend per merged pull request rises while rework doesn't fall, the context or the generators need fixing, not more review.

## 3. People at development time

- **Editor.** The repository ships recommended VS Code extensions (ESLint, Prettier) and workspace settings: format on save, TypeScript errors inline. The same rules show up where people type.
- **Juniors pair with a readability approver** on their first tasks, and shadow-review from week 1 ([readability programme §6](readability.md#6-earning-readability-certification)).
- **Good first issues are generator-shaped.** A new query, a new field, a new screen from the generator: small, real work in a structure that is already correct.

## 4. Designed for AMS and SLAs: supportability rules

Most AMS cost is spent diagnosing problems and fixing data. Both show up as one-off data fixes, change requests, and vague error messages such as "Invalid data". These rules make the system cheap to support and keep incidents short enough to meet the SLOs.

| ID | Rule | Effect on AMS and SLA |
| --- | --- | --- |
| S1 | Every error a user can see has a stable code, a message naming the thing and the value (R16), and a row in the module's troubleshooting table: code, likely cause, what L1 or L2 support does | Support resolves tickets without an engineer |
| S2 | **No production data fixes by SQL.** A recurring fix becomes an audited, permissioned command or admin screen (reverse a movement, release a stuck reservation, re-send an event) | No risky scripts; fixes are repeatable and audited |
| S3 | Every module README has a "How to diagnose" section: dashboards, log queries by `commandId` and correlation ID, and links to runbooks | Faster diagnosis, shorter incidents |
| S4 | Logs and traces follow a scan or command end to end (device, API, workflow, outbox) by `commandId` and correlation ID | L2 can trace "my scan didn't post" alone |
| S5 | Client changes are configuration (packs, settings, flags, decision tables), handled by the implementation team | Change requests stop becoming code releases |
| S6 | The readiness review includes supportability: troubleshooting tables complete, runbooks tried, support handover done ([operating model §4.3](operating-model.md#43-readiness-reviews)) | Nothing reaches production unsupportable |

**AMS metrics**, reviewed monthly with the SLO review:

| Metric | Target (assumption, to set with the first client contract) |
| --- | --- |
| Tickets per module per month, and repeat tickets with the same root cause | Falling; each repeat cause gets a postmortem-style action |
| Share of tickets resolved by L1 or L2 without an engineer | At least 70% within two quarters of general availability |
| Time to resolve, by severity, against the client SLA | Within SLA |
| Data-fix requests that needed an engineer | Zero once S2 commands exist for that module |
| AMS effort per factory per month | Falling as factories are added |

## 5. How the layers fit

| Layer | When | Cost | Detail |
| --- | --- | --- | --- |
| **0. Prevention** (this document) | While writing | Lowest | C1–C6 |
| 1. Machines in CI | Pull request | Low | [Engineering standards §3](engineering-standards.md#3-lint-and-format) |
| 2. AI readability reviewer | Pull request ready for review | Medium | [Readability programme §5](readability.md#5-layer-2-the-ai-readability-reviewer) |
| 3. Owner and readability approvers | Pull request | Highest | [Readability programme §3](readability.md#3-the-two-keys) |

If layers 2 and 3 keep finding the same kind of problem, layer 0 has a gap: a missing lint rule, generator, example or `AGENTS.md` line. Fix the gap, not just the pull request.

## 6. Rollout

| When | What |
| --- | --- |
| Phase 1 | The readability card and loop in `AGENTS.md`; the module `AGENTS.md` template and its per-tool pointer files; the `command`, `query`, `screen` and `migration` generators; the hook scripts, their adapters and the three tool registrations; the acceptance test in each tool ([AI coding tools §9](ai-coding-tools.md#9-phase-1-acceptance-test-in-each-tool-on-windows)); the ready-task issue template, extending the existing `story.yml`; editor settings; the readability teams and ruleset |
| Phase 3 | The inventory receive and transfer flow becomes the reference module; troubleshooting tables and S2 commands for inventory |
| Phase 4 | AMS metrics live, with the first client's SLA |

## 7. Template: module `AGENTS.md`

```markdown
# <module>

What it owns: <one sentence>. Glossary: see README.md#glossary.
Work only in this module. Import other modules through their index.ts only.

## Where code goes
- Business rules: domain/   - Use cases: application/   - Tables and queries: infra/
- HTTP: api/ (controllers only map HTTP to application calls)   - Screens: ui/

## Copy these for common tasks
- New command: <path to reference command and its test>
- New query: <path>
- New screen: <path>

## Never here
- <module-specific don'ts, e.g. "no stock arithmetic outside domain/quantity helpers">

## Before you say done
Hooks must pass. Review runs once, on the full diff (code-reviewer and readability-reviewer agents).
```

## 8. Sources

- Claude Code docs: [hooks reference](https://code.claude.com/docs/en/hooks), [hooks guide](https://code.claude.com/docs/en/hooks-guide), [best practices](https://code.claude.com/docs/en/best-practices) and [subagents](https://code.claude.com/docs/en/sub-agents)
- DORA: [metrics history](https://dora.dev/guides/dora-metrics/history/) and the [RedMonk summary of the 2025 report](https://redmonk.com/rstephens/2025/12/18/dora2025/) (AI adoption and instability)
- Internal: `CLAUDE.md` (imports `AGENTS.md`), `.claude/settings.json` (Sonnet with an Opus advisor), and module `AGENTS.md` files ("Work only in this module")
