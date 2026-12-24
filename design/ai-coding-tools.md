# AI coding tools: Claude Code plans, Cursor and Antigravity build

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Goal | Claude Code, Cursor and Antigravity follow the same rules and pass the same checks, so the tool a developer uses doesn't change the code that gets merged |
| Read with | [AI-assisted development](ai-assisted-development.md), [Development at scale](development-at-scale.md), [Readability programme](readability.md) |

Tool facts in this document were checked against each vendor's documentation on 24 Nov 2026. These tools change monthly. §10 lists what we still have to test ourselves.

## 1. Who does what

| Role | Tool | Does | Never |
| --- | --- | --- | --- |
| **Planner** | Claude Code, with the tech lead | Breaks an epic into ready tasks (§3), writes the zod contract and design-doc changes, and answers the implementer's questions on the issue | Implements the tasks it planned |
| **Implementer** | Cursor by default, or Antigravity, with the developer | Does one ready task in its own worktree, following the issue | Re-plans, widens scope, merges |
| **Reviewer** | Claude Code's `code-reviewer` and `readability-reviewer` agents, then the two human keys | Reviews the branch diff against AGENTS.md and the readability guide | Approves its own work |
| **Integrator** | The merge queue | Re-tests each pull request against the latest `main` | — |

**Why split the roles this way:**

- **Planning needs the whole design; building needs one module.** Planning reads many design documents and writes little, so it is worth a strong model. Building reads one module and makes many small edits, so a mid-tier model with a small context does it more cheaply.
- **The plan is tested by someone else reading it.** If the implementer can finish the task from the issue alone, the plan was good. If it keeps asking questions, the planning needs fixing, not the implementer.
- **A different tool reviews.** The reviewer didn't write the code, so it isn't anchored on the implementer's choices.

Any tool can take any role when needed: a developer can implement in Claude Code, or plan with a tech lead in Cursor. The rules and checks are the same, because they live in `AGENTS.md`, git hooks and CI, not in a tool.

## 2. One set of rules, read by every tool

**A rule is written once, in an `AGENTS.md`.** The root `AGENTS.md` holds the repository rules; each module's `AGENTS.md` holds that module's rules (template in [AI-assisted development §7](ai-assisted-development.md#7-template-module-agentsmd)). Tool files only tell their tool how to load them. A rule copied into a second file drifts.

| What | Claude Code | Cursor | Antigravity |
| --- | --- | --- | --- |
| Root `AGENTS.md` | Through `CLAUDE.md`, which is one line: `@AGENTS.md` | Reads it directly | Reads it directly, always on |
| Module `AGENTS.md` | Reads `CLAUDE.md` files, not `AGENTS.md`. The generator adds a module `CLAUDE.md` (`@AGENTS.md`), which Claude Code loads when it reads files in that folder | Reads nested `AGENTS.md` files and combines them with the parents. Forum reports say this is not always reliable, so the Phase 1 test checks it (§9) | **Doesn't load rules from subfolders at all.** The generator adds one rule file per module (below) |
| Tool-specific files | `CLAUDE.md`, `.claude/agents/`, `.claude/settings.json` | `.cursor/hooks.json` only. No `.cursor/rules` | `.agents/hooks.json` and the generated `.agents/rules/` files only |
| Never created | — | `.cursorrules` | `GEMINI.md` |

Every tool also reads the root rule "before editing a folder, read the `AGENTS.md` nearest to it", so a missed load is caught twice.

**The generated Antigravity rule for a module.** The `module` generator writes it when it creates the module's `AGENTS.md` and `CLAUDE.md`, and nobody edits it by hand:

```markdown
---
trigger: glob
globs: core/inventory/**
---
@[core/inventory/AGENTS.md](core/inventory/AGENTS.md)
```

- The file goes directly in `.agents/rules/` (for example `.agents/rules/core-inventory.md`). Antigravity reads only the top level of that folder.
- **Antigravity silently ignores a rule file with no frontmatter or a wrong `trigger` value** (for example `alwaysOn` instead of `always_on`). A CI check fails the build on any rule file without a valid `trigger`.

**Keep the root `AGENTS.md` short.** Every tool loads it on every turn. Antigravity truncates a rule file above 24 KB and has a 20,000-token budget for always-on rules. Cursor advises rules under 500 lines. Our target is under 12 KB. Detail goes in the design documents, linked from it.

**Personal rules must not contradict the repository's.** Each tool also loads the developer's own global rules: `~/.claude/CLAUDE.md`, Cursor's User Rules, and Antigravity's `~/.gemini/GEMINI.md` or `~/.gemini/AGENTS.md`. Keep personal rules to personal preferences, such as language or how to ask before committing. Style and architecture rules belong in the repository.

## 3. The handoff: the issue is the plan

Claude Code's plan lives in a GitHub issue, not in a chat session, because Cursor and Antigravity can't see Claude Code's sessions. The issue is also where the next person looks.

**A ready task has these fields.** The planner fills them. In Phase 1, a ready-task issue template, extending the existing `story.yml`, gets one section for each.

| Field | What it holds |
| --- | --- |
| Module | Exactly one, for example `core/inventory` |
| Goal | One sentence in the module's domain words |
| Contract | A link to the zod contract section. The contract is merged first, in its own pull request |
| Generator | Which generator to run (`command`, `query`, `screen`, `migration`) and for what |
| Files | The files to create or change |
| Copy this | The existing file or reference-module file to follow |
| Acceptance criteria and tests | `AC1`… in Given/When/Then form, and test cases `TC1`… that tests name as `#123 TC1` |
| Out of scope | What this task must not touch |
| Depends on | Issue numbers that must be merged first |
| Size | About a day and about 400 changed lines at most; otherwise split it |

**Rules for the planner:**

- **Name files and patterns, not code.** A plan that contains the implementation is paid for twice: once to write it in the issue, and again when the implementer types it. The contract is the only code the planner writes.
- **Mark what you are unsure of.** The tech lead reviews every draft before it becomes an issue.
- **Answer questions on the issue,** and update its fields when the answer changes the plan. The issue stays the single source.

**Rules for the implementer** (also in the root `AGENTS.md`):

- **Start only from a ready issue.** Read it with `gh issue view <number>`. If a field is missing, stop and say which one.
- **Restate the issue's plan before writing code,** and wait for the developer to approve it: Claude Code and Cursor in plan mode, Antigravity with its implementation plan.
- **The issue is the plan.** If it is wrong, or the work needs another module, a contract change, a shared hotspot file or a new dependency: stop, comment on the issue, and wait for the planner. Never re-plan silently.

## 4. A task, step by step

1. **Plan.** The tech lead and Claude Code turn an epic into ready tasks with the `task-planner` agent. The tech lead reviews the drafts and creates the issues. Contracts are merged first.
2. **Pick and claim.** The developer picks a ready issue whose dependencies are merged, assigns it to themselves, and sets it to **In progress** on the board.
3. **Isolate.** One worktree and branch per task:

   ```bash
   git fetch origin
   git worktree add ../loomtiq-123 -b feature/123-receive-goods origin/main
   cd ../loomtiq-123 && pnpm worktree:link
   ```

   `pnpm worktree:link` reuses the install of the main checkout. When the lockfiles differ it refuses: run `pnpm install` in the worktree instead. The rules for a linked worktree are in [tools/README.md](../tools/README.md#worktrees).

4. **Build.** Open the worktree folder in Cursor (or Antigravity) and ask: "Implement #123. Follow AGENTS.md." The agent reads the issue, restates the plan, and waits for approval. Then it follows the loop in `AGENTS.md`. The hooks check each edit (§6).
5. **Read every line.** When the agent says it is done, the developer reads the whole diff (R24) and runs the local gate in `AGENTS.md`.
6. **Review.** In Claude Code, in the same worktree: "Use the code-reviewer and readability-reviewer agents on `git diff origin/main...HEAD`." Fix what they find back in the implementer tool.
7. **Open the pull request** (`#123: …`). CI runs; the AI readability reviewer runs when it is marked ready for review; the two keys approve; the merge queue merges.
8. **Finish.** Close the issue with a link to the pull request, and remove the worktree (`pnpm worktree:unlink` in it if it is linked, then `pnpm worktree:remove ../loomtiq-123` from the main checkout).

## 5. What each tool can enforce

| Control | Claude Code | Cursor | Antigravity |
| --- | --- | --- | --- |
| Refuse edits to protected files | `PreToolUse` hook, exit code 2 | `preToolUse` hook, `permission: "deny"` or exit code 2 | `PreToolUse` hook, `decision: "deny"` |
| Lint errors sent back after each edit | `PostToolUse` hook, exit code 2 | `postToolUse` hook, `additional_context`. (`afterFileEdit` can't reply to the agent) | **None.** Its `PostToolUse` hook can only return `{}`. Lint runs in the stop check instead |
| Block "done" until checks pass | `Stop` hook. Input `stop_hook_active` shows a retry | `stop` hook, `followup_message`. Input `loop_count`; `loop_limit` defaults to 5 | `Stop` hook, `decision: "continue"` with a `reason`. No documented retry cap, so our script counts |
| Ask before adding a dependency | `permissions.ask` | `beforeShellExecution` hook, `permission: "ask"` | `PreToolUse` hook on `run_command`, `decision: "force_ask"` (plain `ask` is skipped once the developer has chosen "Always Allow") |
| Approve the plan before code | Plan mode | Plan mode | Plan Review Policy set to **Always Ask** |

**Tool hooks are for speed. The guarantees are the same for every tool.** A hook that sends an error back in the same turn saves a review round and its tokens. But a tool with weaker hooks only costs more rework; it can't get sloppier code merged. These apply whichever tool wrote the code:

- the pre-commit hook (`.githooks/pre-commit`: ESLint and Prettier on the staged files, no extra package) and the pre-push hook (`.githooks/pre-push`: a secret scan; the type check and related unit tests are still to come);
- CI, with every gate;
- CODEOWNERS on `package.json` and `pnpm-lock.yaml`, so a new dependency needs the platform team's approval;
- the two keys.

## 6. Hook scripts: one set, three registrations

The checks are written once, in `tools/ai-hooks/`, as [AI-assisted development C5](ai-assisted-development.md#c5-hooks-the-machine-checks-every-file-as-it-is-written) describes:

| Script | Checks |
| --- | --- |
| `guard-protected-files.mjs` | Merged migrations, `pnpm-lock.yaml`, generated files |
| `lint-edited-file.mjs` | ESLint and Prettier on the edited file, new violations only |
| `check-changed.mjs` | Type check, related unit tests, knip and jscpd on the changed files. With `--with-lint`, also lints them, for Antigravity |
| `ask-before-dependency-change.mjs` | `pnpm add` and `pnpm remove` need the developer's approval |

**Adapters.** Each tool sends different input and expects a different reply. One small adapter per tool, in `tools/ai-hooks/adapters/` (`claude.mjs`, `cursor.mjs`, `antigravity.mjs`), turns its input into one shape (the event, the edited file, how many times the stop check has already retried) and writes the reply in that tool's format. The checks never know which tool called them. Each registration names its tool with `--tool=`.

**No double runs in Cursor.** Cursor also runs the hooks in `.claude/settings.json` by default (its "Third-Party Imports" setting). Without a guard, every check would run twice in Cursor, and the imported copy would have no retry cap. So when a script is registered with `--tool=claude` but the input comes from Cursor, it steps aside and Cursor's own registration does the work:

- **Detect the tool from the input, never from environment variables.** Cursor's input has a `cursor_version` field. Claude Code started inside Cursor's terminal can inherit Cursor's variables, and would then skip its own checks.
- **Stepping aside means an explicit "allow", not empty output.** Cursor treats missing or invalid output from a permission hook (`preToolUse`, `beforeShellExecution`) as a refusal, so an empty reply would block every edit. The imported copy prints `{"permission":"allow"}`, and a refusal from Cursor's own registration still wins.

**Retry cap.** The stop check retries at most twice, then reports what is left and lets the agent stop. Claude Code's adapter reads `stop_hook_active`, Cursor's reads `loop_count`, and Antigravity's counts retries per `conversationId` itself, because Antigravity documents no counter.

The registrations below are added in Phase 1, once the scripts exist. Until then, every edit would fail the hook, including edits to these documents.

**Claude Code** (`.claude/settings.json`): as in [C5](ai-assisted-development.md#c5-hooks-the-machine-checks-every-file-as-it-is-written), with `--tool=claude` on each command.

**Cursor** (`.cursor/hooks.json`). Commands run from the project root. `timeout` is in seconds.

```json
{
  "version": 1,
  "hooks": {
    "preToolUse": [{ "matcher": "Write|Edit", "command": "node tools/ai-hooks/guard-protected-files.mjs --tool=cursor" }],
    "postToolUse": [{ "matcher": "Write|Edit", "command": "node tools/ai-hooks/lint-edited-file.mjs --tool=cursor" }],
    "beforeShellExecution": [{ "command": "node tools/ai-hooks/ask-before-dependency-change.mjs --tool=cursor" }],
    "stop": [{ "command": "node tools/ai-hooks/check-changed.mjs --tool=cursor", "loop_limit": 2, "timeout": 90 }]
  }
}
```

**Antigravity** (`.agents/hooks.json`). Tool names are Antigravity's own. `Stop` takes its handlers directly, with no matcher.

```json
{
  "loomtiq-guards": {
    "PreToolUse": [
      { "matcher": "write_to_file|replace_file_content|multi_replace_file_content",
        "hooks": [{ "type": "command", "command": "node tools/ai-hooks/guard-protected-files.mjs --tool=antigravity" }] },
      { "matcher": "run_command",
        "hooks": [{ "type": "command", "command": "node tools/ai-hooks/ask-before-dependency-change.mjs --tool=antigravity" }] }
    ]
  },
  "loomtiq-checks": {
    "Stop": [{ "type": "command", "command": "node tools/ai-hooks/check-changed.mjs --tool=antigravity --with-lint", "timeout": 90 }]
  }
}
```

## 7. Setting up each tool

Every developer, once:

- `gh auth login` with their own GitHub account. Agents act under their developer's sign-in, never a shared one.
- **Check the tool's data setting before opening company code.** Code is sent to the model provider. Use Cursor's privacy mode, and confirm the equivalent terms for the Antigravity account type we use (§10).
- **Open the worktree folder,** not the main checkout, so the tool's hooks and rules apply to that task.

**Claude Code** (planner and reviewer)

- `CLAUDE.md`, `.claude/settings.json` and `.claude/agents/` load from the repository. Default model Sonnet at high effort, with Opus as the advisor (the repository's setting). The settings switch on two development plugins for every session, local or cloud: superpowers (plan, test first, verify before claiming done) and karpathy-guidelines (small, surgical changes). They also turn off Claude Code's commit trailer, pull request footer and session link (`attribution`), because the repository allows no attribution lines. The `task-planner` agent runs on Opus.
- Plan with the `task-planner` agent. Review with `code-reviewer` and `readability-reviewer`.

**Cursor** (default implementer)

- **Trust the workspace.** Cursor runs project hooks only in trusted workspaces.
- **Check the hooks loaded.** The Hooks tab in Customize should list the loomtiq hooks; errors appear in the Hooks output channel.
- **Use plan mode for each task,** so the agent restates the issue's plan before it edits.
- **Keep terminal commands on approval,** except the local gate commands in `AGENTS.md`.
- **Use the one model the team agreed for implementation,** recorded in this section once chosen. A fixed model lets us compare rework and spend month to month.

**Antigravity** (alternative implementer)

- **Settings → General → Plan Review Policy: Always Ask.** The agent shows its implementation plan and waits; check that it matches the issue.
- **Permission preset: Request Review or Default.** Never Turbo, and never an always-proceed mode in the CLI.
- **Check the hooks loaded** under **… → Customizations → Hooks**.
- **Don't add workflows.** Antigravity has deprecated them in favour of skills.

## 8. Cost

- **Strong model where it decides, cheaper models where they type.** The planner and the AI reviewer use the strong model on a little output each. The implementer uses a mid-tier model in a small context.
- **Spend per merged pull request counts every tool:** Anthropic usage, Cursor seats and usage, and Antigravity usage ([operating model §6](operating-model.md#6-measuring)).
- **Compare tools by results.** Track rework rate and readability `must` comments per pull request, by implementer tool. If one tool's pull requests need clearly more rework, fix its setup first. If that doesn't help, stop using it for implementation.

## 9. Phase 1 acceptance test, in each tool, on Windows

Before the team builds with a tool, a developer runs the same deliberately sloppy change in it, on Windows, as the team does. The tool passes when:

- an edit to a merged migration is refused;
- lint errors (`any`, a nested ternary, a variable named `data`) reach the agent and get fixed: after each edit in Claude Code and Cursor, at the stop check in Antigravity;
- the agent can't finish while a related test fails, and stops after the retry cap with a clear report;
- `pnpm add` asks the developer first;
- asked to quote its module's rules, the agent quotes the module `AGENTS.md`;
- in Cursor, each check runs once, not twice, and the imported Claude Code copy never blocks an edit;
- Claude Code started inside Cursor's terminal still runs its own checks, once.

If Cursor fails the module-rules check, the generator also writes a `.cursor/rules/<tier>-<module>.mdc` file that points to the module `AGENTS.md`. We add that only if the test fails.

## 10. Still to verify

| Tool | What | Why it matters |
| --- | --- | --- |
| Cursor | Whether the `stop` hook's `followup_message` works on Windows. A forum report says it is ignored there | Without it, Cursor's "done" isn't gated locally; pre-push and CI still are |
| Cursor | The tool names its `preToolUse` and `postToolUse` matchers see for edits (`Write`, `Edit`) | A wrong name means the hook never runs |
| Cursor | Whether nested `AGENTS.md` files load reliably | Decides whether the `.mdc` fallback is needed (§9) |
| Cursor | Whether it also loads `CLAUDE.md` or `.claude/agents/` | Could load rules twice, or offer the reviewer agents in Cursor |
| Cursor | Whether the Claude Code hooks it imports receive Cursor's input, with `cursor_version` | The no-double-run guard depends on it |
| Cursor | The current name and behaviour of its plan mode | The implementer must restate the plan and wait before editing |
| Antigravity | Hook exit codes, what happens when a hook crashes or times out, and the hooks' working directory | Decides whether the relative script paths work and whether a broken hook blocks or lets through |
| Antigravity | What the `Stop` input's `executionNum` counts | Could replace our own retry counter |
| Antigravity | How `@[…](path)` resolves paths in a rule file | The generated module rules depend on it |
| Antigravity | Whether a `PreInvocation` hook can return lint findings before the next step | Would give per-edit lint feedback |
| Antigravity | Data-use terms for our account type | Company code must not be used for training |

## 11. Sources

- Cursor: [hooks](https://cursor.com/docs/hooks), [rules](https://cursor.com/docs/rules), [third-party hooks](https://cursor.com/docs/reference/third-party-hooks), forum report: [stop hook `followup_message` on Windows](https://forum.cursor.com/t/stop-hook-followup-message-not-captured-on-windows-execution-log-shows-despite-valid-json-on-stdout/155078)
- Antigravity: [rules](https://antigravity.google/docs/rules), [customization discovery](https://antigravity.google/docs/customization-discovery/), [hooks](https://antigravity.google/docs/hooks?tab=ide), [permissions](https://antigravity.google/docs/permissions), [artifact review](https://antigravity.google/docs/artifact-review/), [skills](https://antigravity.google/docs/skills), [workflows to skills](https://antigravity.google/docs/migration/workflows-to-skills/)
- Claude Code: [hooks](https://code.claude.com/docs/en/hooks), [memory and `CLAUDE.md` imports](https://code.claude.com/docs/en/memory), [subagents](https://code.claude.com/docs/en/sub-agents)
- Internal: `AGENTS.md`, `CLAUDE.md` and `.claude/agents/story-drafter.md`
