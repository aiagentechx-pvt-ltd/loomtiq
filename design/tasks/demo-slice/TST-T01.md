# TST-T01: One test database set per lane (`LOOMTIQ_DB_LANE`)

Written by Claude Code (planner), 1 Dec 2026. **Ready.** It unblocks parallel lanes: all three lanes shared one template database, so one lane's unmerged migrations broke the others' integration tests.

| Field | Value |
| --- | --- |
| Module | `platform/testing` only |
| Goal | Two worktrees can run integration tests at the same time on one PostgreSQL server, each against its own template and worker databases, chosen by an optional environment variable. With the variable unset, nothing changes |
| Contract | None |
| Generator | None |
| Copy this | `platform/testing/src/database.sql-escape.ts` (`TEMPLATE_DATABASE`, `PROTECTED_DATABASES`, `workerDatabaseName`) and its existing tests |
| Depends on | Nothing |
| Size | Small: about 30 lines of source. Stop if over 80 |

## Do

1. **The variable:** an optional `LOOMTIQ_DB_LANE`, read from `process.env`. It must be 1–8 lowercase letters or digits, or the harness throws, naming the variable and the value (R16).
2. **The template name:** a function `templateDatabaseName(env)` returns `loomtiq_testing_template` when the lane is unset, and `loomtiq_testing_template_<lane>` when it is set. Every use of `TEMPLATE_DATABASE` reads the name through this function. If the constant is exported and used elsewhere, keep it as the lane-less default and say where it is used.
3. **The worker names:** `workerDatabaseName(env)` puts the lane after `loomtiq_testing_`, as `loomtiq_testing_<lane>_<project>…`. The existing 63-character trimming still applies, with the lane counted in the prefix.
4. **Protected names:** every lane's template name, and `loomtiq`, can never be dropped or truncated.
5. **Docs:** in `platform/testing/README.md`, explain how a worktree uses it. Its `.env` sets `LOOMTIQ_DB_LANE=a`, and points `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `IAM_DATABASE_URL` at lane databases such as `loomtiq_a` and `iam_a`. `pnpm db:setup:native` (which reads those URLs) creates them. Add a troubleshooting row for "applied migrations that are not in the journal": another tree's migrations are in your database, so use a lane.

## Acceptance criteria and checks

- **TC1** (unit) With the lane unset, the template name and worker names are exactly what they are today.
- **TC2** (unit) With `LOOMTIQ_DB_LANE=a`, the template is `loomtiq_testing_template_a` and a worker name starts with `loomtiq_testing_a_`. A long project name is still trimmed to 63 characters or fewer, and stays valid.
- **TC3** (unit) `LOOMTIQ_DB_LANE=A`, `a-b` and a nine-character value each throw, naming `LOOMTIQ_DB_LANE`.
- **TC4** (unit) A lane template name is protected.
- **TC5** (integration) With the lane unset, `platform-testing:integration-test` passes, as today. Then, with `LOOMTIQ_DB_LANE=t` and lane URLs in the environment, run `pnpm db:setup:native`, then `pnpm db:migrate`, then the same integration test. It passes, and the lane-less template is untouched.
- **Checks:** lint, typecheck and test of `platform-testing`; build from clean `dist`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.

## Out of scope

Changing `tools/db/setup-native.mjs`, which already takes the database names from the URLs. CI, which runs one lane.
