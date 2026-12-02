# INV-T22: Register the M1 movement types and their permissions

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (`domain/`) |
| Goal | The movement-type registry knows every M1 type: where each may go, which statuses it may carry, whether it needs a reason or a source document, and its permission key |
| Contract | INV-T21 merged. No contract change here |
| Generator | None |
| Copy this | `coreMovementTypes` and `savePermission` in `domain/movement-type.ts`; `receiptSave` in `domain/permissions.ts` |
| Depends on | INV-T21 |
| Size | Small: about 200 lines. **Stop rule: past 300, stop and tell the planner** |

**Design decisions**
1. **Types to add to `coreMovementTypes`.** Each type lists only the statuses it may carry. **Never copy `[...stockStatuses]` into a type that issues or ships:** held, blocked or damaged stock must not reach the floor or a customer.

   | Key | Routes (from → to) | Statuses | Status / location | Reason | Source document | Affects valuation | Reversible |
   | --- | --- | --- | --- | --- | --- | --- | --- |
   | `issue_production` | storage, staging → production | `available` | kept / changed | none | optional | false | true |
   | `return_production` | production → storage, staging, quality | `available`, `quality_hold` | kept / changed | none | optional | false | true |
   | `issue_general` | storage, staging → consumption | `available` | kept / changed | required | none | true | true |
   | `ship` | storage, staging → customer | `available` | kept / changed | none | required | true | true |
   | `scrap` | storage, quality, staging, production → scrap | every status | kept / changed | required | none | true | true |
   | `opening_balance` | opening → storage, quality, staging, production | `available`, `quality_hold` | kept / changed | none | none | true | true |
   | `production` | production → consumption, **and** production_output → storage, staging, quality, production | `available`, `quality_hold` | kept / changed | none | required | true | true |
   | `reversal` | every location type → every location type | every status | kept / changed | required | none | true | false |

2. **Reversal and the registry.** `reversal` is in the registry so it has a permission key. A reversal line is checked against the **original** line's type with `from` and `to` swapped, not against these routes (INV-T27).
3. **Permissions.** Add one `PermissionDefinition` per new type to `domain/permissions.ts`, in the `transaction` group, and add each to the exported `permissions`:
   - `issue-production`, `return-production`, `issue-general`, `ship`, `scrap`, `opening-balance`, `production`, `reversal`.
   - Labels name the action plainly, for example "Issue stock to production" and "Reverse a movement".
   - `put_away`, `transfer` and `adjustment` already have keys through `savePermission`. If any of them is missing from `permissions.ts`, add it here.
4. **Packs.** A pack may add sub-types later, such as apparel `issue_cutting` under `issue_production`. Nothing in this task.

**Files:** change `domain/movement-type.ts`, `domain/permissions.ts`, and the domain tests next to them; `README.md` (glossary: each new type in one line); `AGENTS.md` if it lists the types.

**Acceptance criteria and tests** (`INV-T22 TC<n>`, unit)
- **TC1** `checkMovementLine` allows each type's routes and refuses one route outside them per type, with `route_not_allowed`.
- **TC2** `issue_production`, `issue_general` and `ship` refuse `quality_hold`, `blocked` and `damaged` stock. `scrap` accepts every status.
- **TC3** `production` allows production → consumption and production_output → storage, and refuses storage → consumption.
- **TC4** Every type in `coreMovementTypes` has a permission key in `permissions`, and every key is unique.
- **TC5** (manual) The checks in [README §3](README.md#3-rules-for-every-task).

**Out of scope:** posting, HTTP, sub-types, packs.
