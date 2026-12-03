# WRT-T05: `isUniqueViolationOn`, a unique violation on a named constraint

| Field | Value |
| --- | --- |
| Module | `platform/write` only |
| Goal | A command can turn a unique violation on one named constraint into its own refusal, without parsing driver messages |
| Contract | None (platform helper). It sits beside `isUniqueViolation` in `src/unique.ts` |
| Generator | None |
| Copy this | `platform/write/src/unique.ts` (`isUniqueViolation`: walk the error and its `cause` chain); `platform/write/tests/derive-command-id.spec.ts` for a small unit spec |
| Depends on | Nothing |
| Size | Small: about 30 lines. **Stop rule: past 80, stop and tell the planner** |

**Design decisions**
1. Signature: `isUniqueViolationOn(error: unknown, constraint: string): boolean`. True when some error in the cause chain has `code === '23505'` **and** `constraint === <name>`. node-postgres sets `constraint` on its `DatabaseError`; Drizzle wraps it in `cause`.
2. **No message parsing.** It does not regex the English message (R13: `violatedConstraint` in `core/inventory/application/post-reversal.ts` does both; this replaces that).
3. Keep `isUniqueViolation`'s behaviour exactly. If the two share a private cause-walk, that's fine (R10); its depth limit stays 5.
4. Domain-free: it names no table or module (platform rule).

**Files:**
- Change `src/unique.ts`, `src/index.ts` (export) and `README.md` (one troubleshooting row: "A unique violation is not recognised as your constraint": check the constraint name in `schema.ts`).
- Create `tests/unique.spec.ts`.
- Don't touch `src/pipeline.ts` or `infra/`.

**Acceptance criteria and tests** (`WRT-T05 TC<n>`)
- **AC1** *Given* a unique violation on the named constraint, *when* checked, *then* true.
  - **TC1** (unit) A plain object `{ code: '23505', constraint: 'x_uidx' }`, and the same object as the `cause` of an `Error` two levels deep, both give true for `x_uidx`.
- **AC2** *Given* anything else, *when* checked, *then* false.
  - **TC2** (unit) False for: another constraint name; `code: '23503'` with the right name; no `constraint` field; a message that merely contains `"x_uidx"`; `null`; a string.
- **AC3** *Given* the old helper, *when* used, *then* it behaves as before.
  - **TC3** (unit) `isUniqueViolation` is true for a wrapped `23505` and false for `23503`.
- **AC4** Checks.
  - **TC4** (manual) `pnpm exec nx run platform-write:lint`, `:typecheck`, `:test` (run it alone, since `test:local` skips this project); clean build of `platform-write`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.

**Out of scope:** using it in inventory (INV-T30); changing `executeWrite`'s `uniqueField` handling.
