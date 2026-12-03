# INV-M2-T14: Move handling units, and nest one in another

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A whole handling unit, with every unit nested in it, moves to another place in one movement of the chosen placement type. A unit can be put on or taken off a pallet |
| Contract | INV-M2-T03 `moveHandlingUnitsCommandSchema`, `moveHandlingUnitsResultSchema`, `nestHandlingUnitSchema`, `nestHandlingUnitResultSchema`, errors `handlingUnitTooLarge`, `handlingUnitNotHere`, `nestingNotAllowed` |
| Generator | None. No schema change |
| Copy this | `application/place-stock.ts` (four factories over one handler, one permission each) and `post-placement.ts`; `set-inspection-required.ts` for nesting (not a movement) |
| Depends on | INV-M2-T13 |
| Size | Medium: about 400 lines. **Stop rule: past 560, stop and tell the planner** (if past, split nesting into its own task) |

**Design decisions** (ADR-0028 D5, D6)
1. **Four factories:**
   - `putAwayHandlingUnitsCommand`, `transferHandlingUnitsCommand`, `issueHandlingUnitsToProductionCommand`, `returnHandlingUnitsFromProductionCommand`;
   - each uses its existing type and permission (`putAwaySave` and so on);
   - one shared handler in `application/move-handling-units.ts`.
2. **Contents:**
   - The unit and its descendants are found with one query per nesting level, at most `nestingDepthMax` (3) queries per command line. This is the bounded exception to R23; if the reviewer wants one statement, it needs a `.sql-escape.ts` file and CTO office review.
   - Every key of those units with on-hand above zero becomes one line, for its whole on-hand balance, to the same dimensions at `toLocationId`.
   - Each line is checked with `checkMovementLine` against the chosen type.
   - More than `linesMax` lines in total is `handlingUnitTooLarge`.
3. **The handling-unit placement rule from INV-M2-T11 allows these lines.** Pass a flag into the shared line preparation, or keep a separate preparation that calls the same `move-stock.ts` helpers. Never copy ledger writes.
4. **Nest** (`application/nest-handling-unit.ts`, permission `inventory.handling-unit.save`):
   - the parent's type must allow handling units;
   - both units must be in the same place (or the child is empty);
   - depth stays at most 3 and there is no cycle;
   - otherwise `nestingNotAllowed`, naming the field.
   - It updates `parent_handling_unit_id` with the version bumped, plus one audited row. Null takes the unit out.

**Files:**
- Create `application/move-handling-units.ts`, `application/nest-handling-unit.ts`, `tests/integration/move-handling-units.integration.spec.ts` and `tests/integration/nest-handling-unit.integration.spec.ts`.
- Change `infra/handling-unit-repository.ts` (descendants by level, parent update), `domain/permissions.ts`, `tests/permissions.spec.ts`, `index.ts`, `README.md` (glossary: move handling units, nest; troubleshooting: `handling_unit_too_large`) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-M2-T14 TC<n>`)
- **AC1** *Given* a roll unit in receiving, *when* it is put away to a storage place, *then* one `put_away` movement moves its key, and the result names the unit, the line and both keys.
  - **TC1** (integration) As stated.
- **AC2** *Given* a pallet holding two drum units, *when* the pallet is transferred, *then* one `transfer` movement moves both drums' keys.
  - **TC2** (integration) As stated.
- **AC3** *Given* units whose contents together pass 500 keys, *then* `handling_unit_too_large`, and nothing is stored.
  - **TC3** (integration) With `linesMax` reached through test data.
- **AC4** *Given* a unit in place A and a pallet in place B, *when* nested, *then* `nesting_not_allowed`; the same for a cycle and depth 4.
  - **TC4** (integration) The three cases.
- **AC5** *Given* a moved unit, *when* the move is reversed (INV-T27), *then* it is back.
  - **TC5** (integration) As stated.
- **AC6** Branch test and replay test for both commands.
  - **TC6** (integration) As in M1 README §3.
- **AC7** Checks
  - **TC7** (manual) M1 README §3 checks.

**Out of scope:** branch transfers (M3); freezing by unit (M3); HTTP (INV-M2-T21).
