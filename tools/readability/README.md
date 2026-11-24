# Readability baselines (R01)

Layer-1 machine checks for the [readability guide](../../design/readability-guide.md). New code must pass with zero violations. Existing code is listed in dated baseline files that **may only shrink**.

| File | Tool | What it holds |
| --- | --- | --- |
| `eslint-suppressions.json` | ESLint 10 bulk suppressions | Per-file, per-rule counts for existing paths |
| `readability-baseline.knip.json` | knip | Per-file unused-export / unused-file counts |
| `readability-baseline.jscpd.json` | jscpd | Clone list for existing TypeScript/TSX |

Taken on the date in each file's `takenAt` field (knip/jscpd) or recorded in `baseline-totals.json` (ESLint).

## Older files

`older-files.txt` lists the files that existed when the readability checks were turned on. A baseline may name only a file on that list; every other file is a newer file and must pass with no finding. When an older file is renamed, rename it in the list in the same change. Nothing is ever added to the list.

## Shrink a baseline

1. Fix the code (split a long function, rename `data`, remove a duplicate).
2. For ESLint: `pnpm exec eslint <path> --suppressions-location=eslint-suppressions.json` must pass; then prune unused suppressions with `--prune-suppressions` on the workspace (or the files you fixed).
3. For knip/jscpd: re-run `pnpm readability:baseline` only when the owner is deliberately refreshing after fixing a batch of findings — or edit the baseline by hand to drop the fixed entries, then `pnpm readability:check`.
4. Never re-take a baseline to make a failing check pass (AGENTS.md rule 10).

## Scripts

| Script | Who | What |
| --- | --- | --- |
| `pnpm readability:baseline` | Owner only | Re-takes all three baselines |
| `pnpm readability:check` | Everyone / CI | Baseline files only shrink vs `origin/main` (or a ref arg); every named file is an existing file |
| `node tools/readability/check-knip-jscpd.mjs` | CI | Current knip/jscpd findings must stay within the baselines |

## Lint and suppressions

Nx lint targets run from the workspace root via `tools/readability/nx-eslint-plugin.mjs`, always passing `--suppressions-location=eslint-suppressions.json`, so one root suppressions file applies to every project.
