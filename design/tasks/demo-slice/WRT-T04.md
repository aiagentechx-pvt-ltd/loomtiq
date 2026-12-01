# WRT-T04: `deriveCommandId`, a deterministic UUIDv7 from another command id

| Field | Value |
| --- | --- |
| Module | `platform/write` only |
| Goal | A command that runs another command inside its transaction can give it a command id that is the same on every retry, and is a valid UUIDv7 |
| Contract | ADR-0008 decision 5 (a connector derives a deterministic UUID). Rule 11: a command id is a UUIDv7. The result must pass `z.uuidv7()` |
| Generator | None |
| Copy this | `platform/write/src/payload-hash.ts` (hash with `createHash('sha256')`) and `platform/write/tests/payload-hash.spec.ts` |
| Depends on | Nothing |
| Size | Small: about 45 lines of source (stop at 100) |

**Design decisions**
1. Signature `deriveCommandId(sourceCommandId: string, purpose: string): string`. `purpose` names the use (`receive-stock`, `change-status`, `inspection-request:<line id>`).
2. Hash `${sourceCommandId}\n${purpose}` with sha256. Take the first 16 bytes. Set the version nibble to 7 (`(byte6 & 0x0f) | 0x70`) and the variant bits to `10` (`(byte8 & 0x3f) | 0x80`). Format as 8-4-4-4-12 lowercase hex.
3. A `sourceCommandId` that is not a UUID, or a blank `purpose`, throws `RangeError` naming the value (R16).
4. It does not sort by time. A derived id is not a time-ordered key. Say so in the doc comment.

**Files:** Create `src/derive-command-id.ts`, `tests/derive-command-id.spec.ts`. Change `src/index.ts` (export), `README.md` (glossary: derived command id; one line in "when to use"), `AGENTS.md` (one line: a nested command's id is derived, never random). Don't touch `src/command.ts`, `infra/`, other modules.

**Acceptance criteria and tests** (`WRT-T04 TC<n>`)
- **AC1** *Given* the same source and purpose, *when* the id is derived twice, *then* it is identical.
  - **TC1** (unit) Same input, same output; a different purpose gives a different id; a different source gives a different id; the result differs from the source.
- **AC2** *Given* any input, *when* it is derived, *then* the result is a valid UUIDv7.
  - **TC2** (unit) `z.uuidv7().safeParse` succeeds for 200 random sources (fast-check) and for fixed ones.
- **AC3** *Given* bad input, *when* it is derived, *then* it throws.
  - **TC3** (unit) A non-UUID source and an empty purpose each throw `RangeError` whose message holds the value.
- **AC4** Checks.
  - **TC4** (manual) `pnpm exec nx run platform-write:lint`, `:typecheck`, `:test` (run it alone: `test:local` skips this project); clean build (delete `platform/write/dist` and the dist of its build `dependsOn`, then `pnpm exec nx run platform-write:build --skip-nx-cache`); `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.

**Do:** 1. Failing TC1 to TC3. 2. The function and export. 3. TC4, README, AGENTS.

**Out of scope:** Using it (PUR-T04, QA-T03). A time-ordered variant. Changing `executeCommand`.
