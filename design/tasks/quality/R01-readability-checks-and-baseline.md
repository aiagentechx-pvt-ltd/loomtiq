# R01: Turn on the readability checks, with a baseline for the copied code that may only shrink

| Field | Value |
| --- | --- |
| Area | `eslint.config.mjs`, root `package.json` (dev dependencies), new `knip.json` and `.jscpd.json`, `tools/readability/`, `.github/workflows/ci.yml`, three baseline files at the root |
| Goal | The machine-checked rules of the [readability guide](../../readability-guide.md#which-rules-the-machine-checks) run on every change. New code passes with zero violations. Code that exists today is listed in a dated baseline that may only shrink ([readability §4](../../readability.md#4-layer-1-what-ci-checks)) |
| Contract | None |
| Generator | None |
| Depends on | All existing code being in place, so the baseline is taken once |
| Size | About two days |

Owner decisions, 25 Nov 2026: D5 approved these checks and the baseline; the owner approved three new dev dependencies: `eslint-plugin-sonarjs`, `knip` and `jscpd`. Add no other dependency.

## The rules

Add them to `eslint.config.mjs` for `**/*.ts` and `**/*.tsx`, as errors.

| Guide rule | ESLint rule and setting |
| --- | --- |
| R3 empty names | `id-denylist`: `data`, `tmp`, `obj`, `val`. Not `item` (a domain word) |
| R4 nesting | `max-depth`: 3 |
| R5 one job | `max-lines-per-function`: 60, skipping blank lines and comments. `sonarjs/cognitive-complexity`: 15. Only that rule from the plugin, not its recommended set |
| R6 parameters | At most 3 parameters on functions and methods, constructors exempt. Core `max-params` has no constructor exemption, so check `@typescript-eslint/max-params` first. If it can't exempt constructors either, use a `no-restricted-syntax` selector. Write down which one and why in the config comment |
| R7 ternaries | `no-nested-ternary` |
| R13 leftovers | `no-console` (allow none; the logger is the way out). File size: `max-lines` 400, skipping blank lines and comments |
| R14 types | `@typescript-eslint/no-explicit-any`, `@typescript-eslint/no-non-null-assertion` (check whether the current `strict` set already has them) |
| R15 exact values | In `**/domain/**`: ban `new Date()` and `Date.now()` ("Use the injected Clock.") and `parseFloat` ("Use Decimal or Quantity."), as in [engineering standards §3](../../engineering-standards.md#3-lint-and-format) |

**Tests.** In `*.spec.ts(x)`, `*.test.ts(x)` and `*.integration.spec.ts`, turn off `max-lines-per-function` and `max-lines`, because a `describe` block is one long function by design. Every other rule applies to tests.

**Not in this task:** type-checked rules (`switch-exhaustiveness-check`, `strictTypeChecked`), which need `projectService` and are a separate task; the AI tools' hook scripts; pre-commit hooks.

## The baselines

**ESLint.** Use ESLint's built-in bulk suppressions:
- `eslint --suppress-all` writes `eslint-suppressions.json`, a count per file per rule.
- With the file present, a new violation fails. A count that goes down must be pruned with `--prune-suppressions`.

**knip.** Configure `knip.json` for the Nx workspace's projects. Write its findings as JSON to `readability-baseline.knip.json`.

**jscpd.** Configure `.jscpd.json` with a minimum of 10 lines and 70 tokens, over TypeScript and TSX, ignoring generated files, migrations and snapshots. Write its clones to `readability-baseline.jscpd.json`.

**The rules every baseline follows:**
1. It is taken once, on one date written in each file's first entry or in `tools/readability/README.md`.
2. It may list only **existing files**: files present when the baseline is taken, at their loomtiq paths. Code written after that (T01, T02 and later) must pass with zero violations: fix it in this task rather than baseline it.
3. It may only shrink. `tools/readability/check-baselines.mjs` compares each baseline file with the same file on the base branch (`origin/main`, or a ref given as an argument while there is no origin). It fails if a baseline names a file the base version doesn't, or if any count grows. A Node script with no new dependency.

## Do

1. `pnpm add -D --save-exact eslint-plugin-sonarjs knip jscpd`. The lockfile comes from pnpm, never by hand.
2. Add the rules. Run `pnpm lint` and read the totals by rule, to sanity-check the settings before taking the baseline.
3. Fix every violation in code loomtiq wrote (rule 2 above). List what you fixed.
4. Take the three baselines. Write `tools/readability/check-baselines.mjs`, and add root scripts `readability:baseline` (re-take, for the owner only) and `readability:check`.
5. CI: in `.github/workflows/ci.yml`, run knip, jscpd and `readability:check` on the affected projects, next to lint, as blocking steps. ESLint's suppressions already apply inside the existing lint step.
6. Write `tools/readability/README.md`: what each baseline is, how to shrink it (fix the code, then prune), and that nobody re-takes a baseline to make a check pass (rule 10 in `AGENTS.md`).
7. Record the totals per rule in the baseline in `tools/readability/README.md`. They are the starting numbers for the monthly burn-down report.

## Acceptance criteria and checks

- **AC1** New code is held to the rules.
  - **TC1** In a scratch file under a core module, a function with 4 parameters, one with a nested ternary, and one with depth 4 each fail `pnpm lint` with the expected rule. Delete the file afterwards and don't commit it.
  - **TC2** The same file in `domain/` with `new Date()` fails with "Use the injected Clock."
- **AC2** Existing code is baselined, and only existing code.
  - **TC3** `pnpm lint` passes on the whole workspace with the suppressions file.
  - **TC4** A script lists every file named in the three baselines that is not an existing file (rule 2). It prints nothing.
- **AC3** A baseline can only shrink.
  - **TC5** Add one violation to a baselined file: `pnpm lint` fails. Fix one baselined violation without pruning: lint reports the unused suppression; after `--prune-suppressions`, `readability:check` passes and the file is smaller.
  - **TC6** Add a new file name to a baseline by hand: `readability:check` fails, naming the file. Revert.
- **AC4** Nothing weakened.
  - **TC7** No rule that was on before is turned off or downgraded, and no `eslint-disable` is added. `git diff` of `eslint.config.mjs` shows additions only, apart from the plugin registration.
- **AC5** The gate passes: lint, type check, test and build, as in the local gate in `AGENTS.md`.

## Out of scope

Burning down the baseline (planned tasks per area, starting with the web app's `session/session.tsx`). Type-checked lint rules. Editor and AI-tool hooks. The readability-reviewer agent in CI.
