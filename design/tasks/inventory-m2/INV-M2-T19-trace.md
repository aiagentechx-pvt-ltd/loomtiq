# INV-M2-T19: Trace backward and forward

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | From a lot, handling unit or serial, a person sees every movement line it came from (backward) or went into (forward), through receipts, moves and production links (design §6.5, G5) |
| Contract | INV-M2-T04 `traceQuerySchema`, `traceResultSchema` |
| Generator | None |
| Copy this | `application/read-ledger.ts` (a read in the caller's scope; `parseQuery`); `infra/posting.sql-escape.ts` for the shape of a reviewed raw-SQL file |
| Depends on | INV-M2-T16, INV-M2-T04 |
| Size | Medium: about 280 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **One recursive query** in a new `infra/trace.sql-escape.ts`. Drizzle's builder can't express a recursive CTE cleanly, so this **needs the CTO office's review** (rule 5).
   - Start: the lines whose from or to key carries the target.
   - Backward: through `genealogy_link` (produced → consumed), then the lines that brought each consumed key's stock in.
   - Forward: the reverse.
   - The query stops at `depthMax` or `traceRowsMax` and sets `truncated`.
   - It runs under row-level security in the caller's scope.
2. The application layer only maps rows to `traceRowSchema`, including the source document with a nullable id.

**Files:** create `infra/trace.sql-escape.ts`, `application/read-trace.ts` and `tests/integration/trace.integration.spec.ts`; change `index.ts`, `README.md` (glossary: trace backward, trace forward) and `AGENTS.md` (the new raw-SQL file).

**Acceptance criteria and tests** (`INV-M2-T19 TC<n>`, integration)
- **AC1** *Given* INV-M2-T16 TC1's data, *when* bundle 1 is traced backward, *then* the rows reach roll 1 and its receipt with the dye lot, but not roll 2.
  - **TC1** (integration) As stated.
- **AC2** *Given* the dye lot, *when* traced forward, *then* the rows reach all three bundles and, after a later report, the garments.
  - **TC2** (integration) As stated.
- **AC3** *Given* `depthMax=1`, *then* `truncated` is true.
  - **TC3** (integration) As stated.
- **AC4** *Given* another tenant's lot id, *then* the trace is empty.
  - **TC4** (integration) As stated.
- **AC5** Checks
  - **TC5** (manual) M1 README §3 checks; the CTO office approves the `.sql-escape.ts` file.

**Out of scope:** recall workflows; screens; HTTP (INV-M2-T21).
