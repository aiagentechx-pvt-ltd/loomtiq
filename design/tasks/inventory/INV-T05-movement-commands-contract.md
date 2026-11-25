# INV-T05: The inventory movement command contract

| Field | Value |
| --- | --- |
| Area | `core/contracts/src/inventory-commands.ts` (new), its export in `core/contracts/src/index.ts`, `core/contracts/tests/inventory-commands.spec.ts` (new) |
| Goal | The zod schemas and types for the first five movement commands: **receive, put away, transfer, adjust, change status**. The screens, the floor app's queue and the posting engine (INV-T14, T15, T20) build against them in parallel. These are loomtiq's first command contracts with a `commandId` (rule 11), so they set the pattern |
| Contract | This task **is** the contract. Movement types: [inventory design §6.11](../../inventory-design.md#611-movement-types); idempotency: [ADR-0008](../../decisions/0008-idempotent-commands.md) |
| Generator | None |
| Copy this | `core/contracts/src/inventory-read.ts` (INV-T02): reuse its `quantitySchema`, `signedQuantitySchema`, `stockAttributeSchema`, `stockStatuses`, limits and path-constant style; never redefine them (R10). `branch.ts` for named messages |
| Depends on | INV-T02 (on `main`) |
| Size | Medium. About 300 lines including tests |

## The command envelope (every command)

| Field | Rule |
| --- | --- |
| `commandId` | Required. A UUID **version 7** (check how the installed zod validates a v7 UUID; reject other versions), made once per user intent and reused on retry (ADR-0008 §1) |
| `businessDate` | Required. `YYYY-MM-DD`, the branch's business date of the movement (rule 4). The branch comes from the session, never from the body |
| `device` | Optional, together or not at all: `deviceId` (UUID) and `sequence` (integer ≥ 1). Sent by the floor app's queue (ADR-0008 §6, ADR-0023 §7) |
| `note` | Optional, at most 500 characters |

A command has one or more `lines` (at most a named limit, 500). A line's quantity is in the unit the person entered; the server converts it to the base unit (§6.4). Quantities are decimal strings with their unit (rule 3): reuse INV-T02's schemas.

## The five commands

| Command | Lines | Command-level fields |
| --- | --- | --- |
| `receiveCommandSchema` (movement `receipt`) | `itemId`, `variantId` (nullable), `quantity` (> 0), `toLocationId`, optional `lot { code, attributes[] }`, optional `handlingUnit { code (nullable: the server numbers it), typeKey, attributes[] }`. Attributes reuse `stockAttributeSchema` (with `source`) | `sourceDocument { type, id \| null, code }` (nullable): the purchase order, packing list or ASN it comes from |
| `putAwayCommandSchema` (`put_away`) | `stockKeyId`, `quantity` (> 0), `toLocationId` | — |
| `transferCommandSchema` (`transfer`, within one branch) | `stockKeyId`, `quantity` (> 0), `toLocationId` | — |
| `adjustCommandSchema` (`adjustment`) | `stockKeyId`, `quantity` (signed, never zero: the change) | `reasonCode` (required) |
| `changeStatusCommandSchema` (`status_change`) | `stockKeyId`, `quantity` (> 0), `toStatus` (one of `stockStatuses`), `toStatusReason` (nullable) | `reasonCode` (required) |

- A line moving existing stock names it by `stockKeyId`: the stock key already fixes item, variant, location, lot, handling unit, status, segment and owner.
- `toStatus` equal to the stock key's current status is a server rule (it needs the database), not a schema rule.
- A **result** schema for all five: `{ commandId, movementId, lineIds[] }`. A replay returns the same result (ADR-0008 §3).
- **Error codes** the commands can return, as named constants with their messages, for both sides to share: `idempotency_conflict`, `sequence_gap`. The rest come from `platform/write`'s envelope; don't redefine those.
- **Paths:** `POST /v1/inventory/movements/receipt`, `/put-away`, `/transfer`, `/adjustment`, `/status-change`, exported the way `inventoryReadPaths` is.
- Reason codes, movement sub-types and status reasons come from packs: in the contract they are codes (lowercase letters, digits, `_`, 1–40 characters), never lists of words.

## Acceptance criteria and checks

Name each test after its case (`INV-T05 TC1`) and the behaviour, in domain words.

- **AC1** Every command is idempotent by contract.
  - **TC1** Each of the five schemas rejects a missing `commandId`, a non-UUID, and a UUID version 4; accepts a version 7.
  - **TC2** `device` with `deviceId` but no `sequence` (or the reverse) is rejected; `sequence` 0 is rejected.
- **AC2** Quantities are exact and say what they mean.
  - **TC3** A JavaScript number as a quantity value is rejected; a negative or zero quantity is rejected for receive, put away, transfer and change status; an adjustment of `"0"` is rejected and `"-2.5"` accepted.
- **AC3** Dates are business dates.
  - **TC4** `businessDate` `2026-11-25` is accepted; an ISO instant, `2026-13-01` and a missing date are rejected.
- **AC4** Reasons are required where the movement type needs them.
  - **TC5** An adjustment or status change without `reasonCode` is rejected; a receipt without one is accepted.
- **AC5** Bounded.
  - **TC6** No lines, and one more than the line limit, are rejected.
- **AC6** Attributes say where they came from.
  - **TC7** A receipt line's lot attribute without `source` is rejected.
- **AC7** `core-contracts` lint, typecheck and test pass; `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` pass.

## Out of scope

The posting engine, receipts table and endpoints (INV-T03, T14, T15, T20). The other movement types (§6.11). Transfers between branches. Found stock with no stock key yet (a later task). Approval before posting. Any change to `inventory-read.ts` other than exporting a schema it already defines.
