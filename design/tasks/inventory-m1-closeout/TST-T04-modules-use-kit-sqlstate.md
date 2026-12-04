# TST-T04: Each module's tests read a database error code through the test kit

| Field | Value |
| --- | --- |
| Module | Nine parts, one module each (the table below). Test files only: nothing outside a `tests/` folder changes |
| Goal | No module's tests keep their own reader of a database error code. Eight modules do today. Five of those readers accept five digits only, so a code with a letter (`40P01`, `55P03`, `P0001`) reads as no code. One accepts any five characters and three accept any text. The kit's `postgresCode` and `expectPostgres` (TST-T03) replace them. `platform/tenancy` must keep its copy, and corrects it |
| Contract | None |
| Generator | None |
| Copy this | `platform/testing/tests/postgres-error.spec.ts` (how the two functions are called) and `platform/testing/src/postgres-error.ts` (what they do) |
| Depends on | TST-T03 (done). Part i also waits for the CTO office (rule 5) |
| Size | Small: no part changes or deletes more than 40 lines. **Stop rule: a part that needs more than 60 lines, or a file this task doesn't name, stops and tells the planner** |

**How it was found.** TST-T03 named six copies. A wider search on 3 Dec 2026 found three more readers, in `core/org`, `platform/entitlements` and `platform/periods`. They take any text as the code, so they have no fault with letters, but they are copies of what the kit now exports.

**Design decisions**
1. **One part is one module and one commit.** The parts don't depend on each other. Do them one at a time, in any order.
2. **Imports and names only.** No expected code changes, no test is removed, and no check gets weaker (rule 10).
3. **A call that should succeed is awaited plainly** (part f). Today four checks pass when the call succeeds, and also when it fails without a code. A plain `await` fails the test with the real error.
4. **`platform/tenancy` keeps its reader.** The kit imports tenancy, so tenancy's tests can't import the kit. Only the pattern changes (part i).
5. **These look alike and stay as they are,** because none of them reads a database error code for a test to compare:
   - `mentions(error, text)` in the org and workforce tests: it looks for a constraint name or message text.
   - `codeOf(run)` in `platform/periods/tests/periods.spec.ts` and `platform/numbering/tests/template.spec.ts`: it reads an application error's code.
   - `lockFailureSqlState` in inventory's simulation: it looks for two given codes, and was corrected in the INV-T34 follow-up.

**Parts**

| Part | Module (Nx project) | Files | Change |
| --- | --- | --- | --- |
| a | `core/inventory` (`core-inventory`) | Delete `tests/integration/postgres-expect.ts`. Change the five specs that import it: `balance`, `item-copy`, `ledger`, `location` and `stock-key` (each `*.integration.spec.ts`) | Each spec takes `expectPostgres` from its existing `@loomtiq/testing` import. Its calls stay as they are (42 in all) |
| b | `core/purchasing` (`core-purchasing`) | Delete `tests/integration/postgres-expect.ts`. Change `tests/integration/purchasing-tables.integration.spec.ts` | The same. Its 10 calls stay |
| c | `core/master-data` (`core-master-data`) | Change `tests/integration/item.integration.spec.ts` | Delete its own `postgresCode` and `expectPostgres`, and take `expectPostgres` from the existing kit import. Its 12 calls stay |
| d | `core/quality` (`core-quality`) | Delete `tests/integration/sql-state.ts`. Change `tests/integration/inspection-request.integration.spec.ts` | Its five `expectSqlState` calls become `expectPostgres` from the kit: one name for one thing (R1) |
| e | `platform/write` (`platform-write`) | Change `tests/integration/command-fixture.ts` and `tests/integration/command-receipt.integration.spec.ts` | Delete `sqlStateOf` from the fixture. The spec's two checks read the code with the kit's `postgresCode` |
| f | `core/org` (`core-org`) | Change `tests/integration/org-unit-spike.integration.spec.ts` | Delete `codeOf`. `rejection` returns `postgresCode(error)`, or `null` when the call succeeds. The four checks that a call is accepted (`.toBeUndefined()`) become a plain `await` of the call. The one `.toBeDefined()` becomes `.not.toBeNull()`: `null` is defined, so the old check would pass for a call that never failed |
| g | `platform/entitlements` (`platform-entitlements`) | Change `tests/integration/entitlements.integration.spec.ts` | Delete `sqlState`. Its one use becomes `postgresCode` |
| h | `platform/periods` (`platform-periods`) | Change `tests/integration/periods.integration.spec.ts` | Delete `pgCode`. Its two uses become `postgresCode`. `failure` stays |
| i | `platform/tenancy` (`platform-tenancy`) | Change `tests/probes.sql-escape.ts` | **Waits for the CTO office.** The pattern in `postgresCode` becomes a named constant: five characters, each a digit or a capital letter, as in the kit. One comment says why this copy stays. No SQL changes |

Commit subject for a part: `TST-T04<part>: <module> tests read database error codes through the test kit.` Each commit holds that part's files only.

**Acceptance criteria and tests** (`TST-T04<part> TC<n>`, all manual: the task adds no test)
- **AC1** *Given* a part, *when* its module's checks run, *then* they all pass.
  - **TC1** `pnpm exec nx run <project>:lint`, `:typecheck`, `:test`, and `:integration-test --skip-nx-cache`. Report the number of tests the integration target ran.
  - For part e: `platform-write`'s `tests/architecture.spec.ts` can time out on a busy machine. Rerun that file alone with `--testTimeout=400000` before calling it a failure.
- **AC2** *Given* a check the part touched, *when* its expected code is wrong, *then* the test fails.
  - **TC2** In one call, put another code in place of the expected one (`23505` for `23514`, or the other way round). Run that spec file alone and see the test fail. Put the code back and see it pass. Report the call and the failure line.
- **AC3** *Given* a finished part, *when* its `tests/` folder is searched, *then* no copy is left.
  - **TC3** This pattern finds nothing in the module's `tests/` folder: `\\d\{5\}|postgres-expect|sql-state'|sqlStateOf|expectSqlState|pgCode|function sqlState\(|function codeOf\(error|function (postgresCode|expectPostgres)\(`. Its first part looks for the text `\d{5}` as a helper writes it, not for five digits: every expected code is five digits. For part i the pattern is `\\d\{5\}` only.
- **AC4** *Given* a finished part, *when* the repository checks run, *then* they pass.
  - **TC4** `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd`. The count of jscpd clones doesn't rise.

**Out of scope:**
- production code that reads a database error code (`core/org/application`, `core/workforce/application/errors.ts`, `platform/periods/src/application/fiscal-year.ts`, `platform/iam/src/login.ts`, `platform/db/src/client.ts`, and `isUniqueViolationOn` in `platform/write`). Each compares with a code it knows, none uses the digit pattern, and none may import the test kit;
- the helpers in design decision 5;
- `expectCheckViolation` in the kit;
- changing `expectPostgres` or `postgresCode`.

## Reviewed, 4 Dec 2026 (planner)

Parts a to h are accepted and committed, one commit per module. Part i waits for the CTO office.

- **The diffs:** each is what its row says. Three files are deleted: two `postgres-expect.ts` and one `sql-state.ts`.
- **TC2, by the implementer:** in each module one call got a wrong expected code, its test failed, and it passed again once the code was put back.
- **The planner's rerun, without the cache:** lint, typecheck, unit tests and the whole integration target pass for each of the eight projects. Integration tests: inventory 143, purchasing 45, master-data 38, quality 20, org 78 with 1 skipped, write 26, entitlements 32, periods 6. Baselines and knip-jscpd pass, with 233 clones as before.
- **One timeout, not from this task:** `platform-write`'s `tests/architecture.spec.ts` timed out at 5 s in the full unit run on a busy machine. Alone it passes, 5 of 5.
- **A fault in this file, found by the implementer:** TC3's pattern began with `\d{5}`, which matches every expected code. It now looks for the text `\d{5}`. With that pattern the eight `tests/` folders have nothing left, and it still finds tenancy's copy.
