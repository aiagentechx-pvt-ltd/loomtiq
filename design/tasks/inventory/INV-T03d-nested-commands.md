# INV-T03d: `executeCommand` inside a caller's open command session (one transaction, two receipts)

Drafted by the task-planner agent (30 Nov 2026). Follows INV-T03a (the command receipt). Decision D32 (ADR-0025): purchasing's `ConfirmGoodsReceipt` and inventory's `ReceiveStock` commit or fail together.

| Field | Value |
| --- | --- |
| Module | `platform/write` only |
| Goal | A command's handler can run another command **inside the same transaction**. Both keep their own receipt (each its own `commandId`, so each replays on its own), both are permission-checked and validated, both write audit rows under **one** change set, and a failure anywhere rolls both back |
| Contract | None changed. `CommandSession` gains one member (see 1). [ADR-0008](../../decisions/0008-idempotent-commands.md); rule 11; ADR-0025 owner's answer D32 |
| Generator | None. No table change |
| Copy this | `platform/write/src/command.ts` (`runNewOrReplay`, `replayOrConflict`) for the steps that run in a given transaction, and `platform/write/tests/integration/command-receipt.integration.spec.ts` for the fixture command, `callerOf`, `asTenant` and the audit probe |
| Depends on | INV-T03a committed. `src/command.ts` is in the working tree now, so read it as committed before you start |
| Size | Small: about 150 lines. If the diff passes 300 lines, stop and tell the planner |

## Design decisions

1. **One new member on the session:** `executeNested(command, body)`. It runs another `CommandDefinition` and returns its result (the result only, not the `{ data }` envelope). It is built where the session is built, inside `runNewOrReplay`, from the values already there: the same `tx`, `changeSetId`, `caller` and `auth`.
2. **What the nested run does** is exactly what a top-level command does after the transaction opens, via the same function (R10; don't copy the steps): permission (`assertAllowed` with the same caller, so the inner command's own permission is checked: `AUTH-005` for a caller without it), validate the body (`WRITE-001`, no receipt), hash, look the inner `commandId` up in the receipts, then replay, conflict or run. On a run it appends the inner command's audited rows (module is the inner command's module) and inserts the inner receipt with its own `commandId` and `module.name`.
3. **Replay inside a new outer.** If the inner `commandId` already has a receipt with the same hash and type, the inner returns its stored result and runs nothing (no handler, no audit rows). The outer continues and commits with its own receipt. A different hash or type is `idempotency_conflict`, thrown inside the outer, so the whole outer rolls back.
4. **Outer replay.** If the outer `commandId` has a receipt, the outer returns its stored result before its handler runs, so the inner is not called at all.
5. **Failure.** Any error from the inner propagates out of the outer handler, and the transaction rolls back: no outer receipt, no inner receipt, no audit rows from either. The reverse holds too: an error after the inner succeeded rolls the inner back. The existing recovery in `executeCommand` (look up the outer receipt once more after an error, for two requests at once) is unchanged and covers the outer only.
6. **Audit trail.** Both commands' rows share the change set that `withAuditedTransaction` opened.
7. **Nesting depth.** Any: the inner's session also has `executeNested`. No guard is added (R9).
8. Export the new session type member through `index.ts` (it is part of `CommandSession`, already exported). Don't change `executeWrite`.
9. **A fix to INV-T03a, added by the planner in review (30 Nov 2026).**
   - **The gap.** In `executeCommand`, the recovery lookup after a failure (`peerReceipt`) is skipped when the error is a `WriteError`. INV-T03a's design decision 8 says to look the receipt up after any error in the run, audit or insert step.
   - **The case it breaks.** Two requests with the same `commandId` run at once. The first posts. The second fails with a business error (for example, not enough stock) and returns that error instead of the first's result.
   - **The fix.** Skip the lookup only for `AuthError`, so a replay never leaks a result. An invalid body still rethrows, because `peerReceipt` returns null when the body doesn't parse. A conflict stays a conflict.
   - **Tests:** TC12 and TC13 below.

## Files

Change: `src/command.ts`, `README.md` (the nested command, with a one-line "when to use": purchasing and inventory share one transaction; glossary: nested command; troubleshooting row: "a nested command fails with `idempotency_conflict`" means the inner `commandId` was used with other content), `AGENTS.md` (one line: a command that needs another module's command uses `executeNested`, never a second transaction).
Create: `tests/integration/command-nested.integration.spec.ts`, and `tests/integration/command-fixture.ts` if the INV-T03a spec's fixture (`fixtureCommand`, `callerOf`, `asTenant`, the audit probe) is moved there so both specs use it. Moving it changes the INV-T03a spec's imports only; its cases stay as they are.
Don't touch: `src/pipeline.ts` (`executeWrite`), `infra/` (no table change), any other module, `tsconfig.build.json`, the migrations.

## Acceptance criteria and checks

Name each test `INV-T03d TC<n>` plus the behaviour. Use fixture commands defined in the test (an outer that calls an inner, each with its own `commandId`, a handler counter and one audit row), `useTestDatabase` and the two-tenant fixture. No `core` module.

- **AC1** *Given* an outer command that calls an inner one, *when* both succeed, *then* they commit together.
  - **TC1** (integration) The outer returns its result. Two receipts exist, one per `commandId`, with command types `write.outer` and `write.inner` (the fixture's `module.name`). Audit rows of both commands exist and share one change set id.
  - **TC2** (integration) The inner returns its own result to the outer handler (the handler uses it), and each handler ran once.
- **AC2** *Given* a failure, *when* it happens in either command, *then* nothing is stored.
  - **TC3** (integration) The inner handler throws a business error: the outer rejects with the same error; no outer receipt, no inner receipt, no audit rows.
  - **TC4** (integration) The outer handler throws after the inner succeeded: no receipts, no audit rows from either. The inner's stored result is not visible to a retry's lookup.
  - **TC5** (integration) The inner is refused for permission (`AUTH-005`, a caller that holds the outer's key but not the inner's): nothing is stored. An invalid inner body: `WRITE-001`, nothing stored.
- **AC3** *Given* retries, *when* a command is replayed, *then* handlers do not run again.
  - **TC6** (integration) The outer fails after the inner succeeded, then the same two `commandId`s run again and succeed: each handler has run twice in total (the first run rolled back), and there is one receipt each. A third call with the same two ids returns the first result and no handler runs.
  - **TC7** (integration) The inner `commandId` was already used on its own (a standalone call) with the same body. A new outer that nests it returns the stored inner result without running the inner handler (its count unchanged). The outer commits and its audit rows exist, the inner has no new rows.
  - **TC8** (integration) The inner `commandId` was used before with other content: the outer rejects with `idempotency_conflict` (409) and nothing new is stored.
- **AC4** *Given* two tenants, *then* receipts stay separate.
  - **TC9** (integration) Two tenants run the same two `commandId`s: each tenant has its own two receipts.
- **AC5** Nothing else changed.
  - **TC10** The INV-T03a specs (`INV-T03 TC1`… in `command-receipt.integration.spec.ts`) pass unchanged. `pnpm exec nx run platform-write:integration-test --skip-nx-cache`, and lint, typecheck and unit tests of `platform-write` and its callers pass. `core-org` and `core-access` integration tests (they use `executeWrite`) pass, one project at a time.
  - **TC11** `node tools/readability/check-baselines.mjs`, `pnpm readability:knip-jscpd`; `platform-write:build` from clean `dist` folders.
- **AC6** *Given* a concurrent duplicate, *when* the second request fails with a business error after the first stored its receipt, *then* the second returns the first's result (design decision 9).
  - **TC12** (integration) The fixture handler throws a `WriteError` only on its second run, after the first run has committed. A second call with the same `commandId` and body returns the first's stored result. To make the second call reach the handler, delete nothing: let the fixture look up the receipt late, or have the first commit between the second's lookup and its handler. Copy how the INV-T03a spec forced its concurrent case.
  - **TC13** (integration) The same scenario with a different body ends in `idempotency_conflict`, not in the business error. A caller without the permission still gets `AUTH-005` and no result.

## Do (in order)

1. Confirm INV-T03a is committed and its tests pass.
2. Move the fixture to `command-fixture.ts` (if you do), re-run the INV-T03a spec.
3. Failing tests TC1 to TC9; then the change in `command.ts`.
4. TC10, TC11, then `README.md` and `AGENTS.md`.

## Out of scope

The purchasing and inventory commands themselves; any `core` module; the per-device sequence (INV-T03b); retention (INV-T03c); a "replayed" flag on the result; one `commandId` covering two commands; a saga or a second transaction (rejected by D32); recovery when two **different** outer commands nest the same inner `commandId` at once (the second fails on the receipt's primary key and rolls back; the retry then replays the inner).
