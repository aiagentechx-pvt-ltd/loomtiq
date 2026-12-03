# TST-T03: The test kit reads and asserts any SQLSTATE

| Field | Value |
| --- | --- |
| Module | `platform/testing` only |
| Goal | A test can wait for any database error code. Today `postgresCode` accepts five digits only, so a code with a letter comes back as `null`: `40P01` (deadlock), `55P03` (lock timeout), `P0001` (raised by a function). The kit doesn't export the helper either, so six other modules' tests carry their own copy, most with the same fault |
| Contract | None. `postgresCode(error): string \| null` keeps its signature |
| Generator | None |
| Copy this | `src/scope.ts` `expectCheckViolation` (an assertion that lets the error leave the transaction); `tests/token.spec.ts` (the shape of a unit spec) |
| Depends on | Nothing. It can run beside a `core/inventory` task |
| Size | Small: about 25 lines of source. **Stop rule: past 60, stop and tell the planner** |

**How it was found.** The INV-T34 review on 3 Dec 2026. The simulation's deadlock report used the same pattern and could never fire. That check was fixed in its own file. The pattern is still in the kit and in the copies.

**Design decisions**
1. **A SQLSTATE is five characters, each a digit or a capital letter.** Give the pattern a name (R8). A five-letter Node code such as `EPIPE` also matches. That is accepted: every caller compares the result with the code it expects, so a wrong code still fails the test.
2. **New `expectPostgres(code, run)`** in `src/postgres-error.ts`, next to `postgresCode`.
   - It passes when `run` fails with that SQLSTATE, on the error or anywhere on its `cause` chain.
   - It fails the test when `run` succeeds. The error names the code expected.
   - It fails the test when `run` fails with another code or with none. The error names the code expected and the code seen (R16), and its `cause` is the original error (R17).
   - Both failures are a plain `Error`. No new error class.
3. **`expectCheckViolation` stays as it is.** It has its own rule for a rejected test token.
4. **Both functions are exported from `src/index.ts`.** The modules' copies are replaced in TST-T04, one module at a time. If knip reports the new exports as unused, stop and tell the planner: never add an ignore.

**Files:**
- Change `src/postgres-error.ts`, `src/index.ts`, `README.md` (glossary: SQLSTATE; one line on `expectPostgres`) and `AGENTS.md` (one line: assert a database error with `expectPostgres`; never copy it into a module).
- Create `tests/postgres-error.spec.ts`.
- Don't touch `src/scope.ts`, `src/isolation.ts`, `tests/probes.sql-escape.ts` or any other module.

**Acceptance criteria and tests** (`TST-T03 TC<n>`, unit: no database is needed)
- **AC1** *Given* an error whose code has a letter, *when* the kit reads it, *then* the code comes back.
  - **TC1** `postgresCode` returns `40P01`, `55P03` and `P0001`, each set on the error itself. **Write this first and see it fail.**
  - **TC2** `postgresCode` returns `40P01` from a `cause` two levels down, under a wrapper whose own `code` is not a SQLSTATE (`ECONNREFUSED`).
- **AC2** *Given* what worked before, *when* the kit reads it, *then* nothing changed.
  - **TC3** `postgresCode` returns `42501`. It returns `null` for an error with no code, for `null`, for a string, and for a `cause` chain that loops.
- **AC3** *Given* a call that should fail with one code, *when* `expectPostgres` runs it, *then* only that code passes.
  - **TC4** It passes when `run` rejects with the code, on the error and on its cause.
  - **TC5** It rejects when `run` resolves. The message names the code expected.
  - **TC6** It rejects when `run` rejects with another SQLSTATE, and when it rejects with none. The message names the code expected and the code seen, and `cause` is the original error.
- **AC4** Checks.
  - **TC7** (manual) `pnpm exec nx run platform-testing:lint`, `:typecheck`, `:test`, and its integration test `--skip-nx-cache` (13 pass today); `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.

**Out of scope:**
- the copies in other modules' tests (TST-T04): `core/inventory` and `core/purchasing` (`tests/integration/postgres-expect.ts`), `core/master-data` (`item.integration.spec.ts`), `core/quality` (`sql-state.ts`) and `platform/write` (`command-fixture.ts`);
- `platform/tenancy`'s copy in `tests/probes.sql-escape.ts`. The kit imports tenancy, so tenancy's tests keep their own copy. TST-T04 corrects its pattern, with CTO-office review (rule 5);
- changing `expectCheckViolation`.

## Reviewed, 3 Dec 2026 (planner)

The commit is accepted. TST-T03 is done.

- **The commit:** the five files named. TC1 failed first (`null` where `40P01` was expected). Knip did not report the new exports.
- **The planner's rerun, without the cache:** lint, typecheck, unit 24 of 24, integration 13 of 13, baselines, knip-jscpd (one clone fewer: 233).
- **Left as it is:** when `run` succeeds, the error says only `expected SQLSTATE <code>`, as `expectCheckViolation` does.
- **Next:** TST-T04, one module at a time. It is not written yet.
