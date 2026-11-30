# MD-T01b: Items: create, rename and deactivate through `@loomtiq/write`, permissions and the "item changed" listener port

Drafted by the task-planner agent (30 Nov 2026).

| Field | Value |
| --- | --- |
| Module | `core/master-data` only |
| Goal | An authorised user can create an item and change its name or active flag. Each write is permission-checked, validated, audited and version-guarded by `executeWrite`. In the same transaction, master-data calls every registered "item changed" listener, so a module's copy is current at commit, and a listener that fails rolls the whole write back (ADR-0027 §4) |
| Contract | MD-T00: `createItemSchema`, `updateItemSchema`, `itemSchema`, `itemChangeSchema`, `itemMasterMessages` |
| Generator | None. No table changes |
| Copy this | `core/reference/application/units.ts` (`createUnitOfMeasure`, `updateUnitOfMeasure`, `createUnitCommand`, `updateUnitCommand`, `rereadUnit`, `unitData`) for the `WriteCommand` shape and the thin exported functions. `core/reference/application/common.ts` for the deps types and helpers, **but don't copy it text for text**: jscpd (minimum 10 lines) would flag the clone. Write only the helpers this task needs. If jscpd still flags one, stop and tell the planner (the fix is a shared helper in `platform/write`). `core/reference/domain/permissions.ts` for permission definitions. `core/reference/tests/integration/reference.integration.spec.ts` for the integration style (the write deps, `PermissionCatalogue`, granting a key set) |
| Depends on | MD-T01 merged |
| Size | Medium: about 380 lines, not counting generated files. If the diff passes 450 lines, stop and tell the planner |

## Design decisions

1. **Permissions** in `domain/permissions.ts`, added to the module's `permissions` list: `master-data.item.view`, `master-data.item.save` (create) and `master-data.item.edit` (rename, activate and deactivate), group `master`, module label "Master data". Only actions the catalogue allows. `view` is registered now and used by later reads and by MD-T01c's feed.
2. **Two commands in `application/item.ts`:** `createItem(deps, body)` and `updateItem(deps, id, body)`, each calling `executeWrite` with a `WriteCommand` (module `master-data`, entity `item`). Both need a corporate assignment, as the reference units do (`assertCorporate`, kept as a small local helper).
   - **Create:** `expectedVersion` null; the zod schema is `createItemSchema`; `write` checks that `baseUnitId` is an active unit through the deps' `isActiveUnit` check (see 4), inserts, re-reads, notifies listeners (see 5) and returns the record. A duplicate code is `WRITE-001` on field `code` with `itemCodeTaken`: use the command's `uniqueField`, so the unique index is the only check.
   - **Update:** `expectedVersion` is the body's `version`; `load` finds the item by the route id (a malformed id is not found); `write` calls `updateItem` in the repository, which returns `conflict` for a stale version; then re-reads and notifies. The audited row lists the changed fields with before and after.
   - `toData` returns `itemSchema`'s shape, parsed with the contract (no `as`).
3. **Audit.** One audited row per command with `entity` `item`, fields `code`, `name`, `base_unit_id`, `base_decimals`, `round_mode`, `active` (create) or `name`, `active` (update), as the reference units do.
4. **The base unit check is a port, not an import.** `core/reference` exports no function that reads a unit by id, and a peer module is read only through its `index.ts`. So the write deps carry `isActiveUnit(tx, unitId): Promise<boolean>`. The host wires it to `@loomtiq/reference` (a one-function export in `core/reference`: remaining question Q-A). Tests give it a fake that knows two unit ids.
5. **The listener port, `application/item-listeners.ts`.**
   - `ItemChangeListener` is a function taking one object, `{ tx, tenantId, change }`, with `change` the contract's `ItemChange`, and returning a promise.
   - `ItemChangeListeners` is a small class with `register(listener)` and `notify(input)`. `notify` calls each listener in registration order, one after another, and lets any error out (rule: never swallow an error, R17).
   - Master-data never imports a module that listens. The host creates one `ItemChangeListeners`, registers each module's listener and passes it to the write deps (`deps.listeners`). A missing `listeners` is an empty one.
   - A command calls `notify` inside `write`, after the row is saved and re-read, with `tenantId` from the stamp and `change = { item, variant: null }`.
6. **Exports from `index.ts`:** `createItem`, `updateItem`, `ItemChangeListeners`, the types `ItemChangeListener`, `MasterDataWriteDeps`, the three item permission definitions (and they join `permissions`).
7. **Rename and deactivation are the only updates.** Code, base unit, decimals and rounding rule have no update path (contract).

## Files

Create: `application/item.ts`, `application/item-listeners.ts`, `application/deps.ts` (the deps type and the few helpers), `tests/item-listeners.spec.ts`, `tests/permissions.spec.ts` (if none covers the list), `tests/integration/item-commands.integration.spec.ts`.
Change: `domain/permissions.ts` (three definitions, added to `permissions`), `index.ts`, `application/index.ts` only if it exports, `README.md` (the commands, the listener port and who wires it; glossary: listener, copy; troubleshooting row: "an item write fails with a listener error"), `AGENTS.md` (the item write path is the only writer of `master_data.item`; modules read through `index.ts` or keep a copy fed by the listener port).
Don't touch: `infra/` (no table change), `project.json`, `tsconfig*.json` (MD-T01 did the plumbing; if a missing alias appears, add it and say so), `core/contracts`, `core/reference`.

## Acceptance criteria and checks

Name each test `MD-T01b TC<n>` plus the behaviour. Integration tests use the write-deps style of `core/reference`, a `PermissionCatalogue` with the three keys, a fake `isActiveUnit`, and a recording listener.

- **AC1** *Given* an authorised corporate user, *when* an item is created, *then* it is stored, audited and returned.
  - **TC1** (integration) The result parses with `itemSchema`: `version` 1, `active` true, `roundMode` `half-up` by default. One audit row for entity `item` lists the fields. History for the item shows it.
  - **TC2** (integration) A second item with the code in another letter case: `WRITE-001` on `code`, message `itemCodeTaken`. The same code in the other tenant works.
  - **TC3** (integration) A `baseUnitId` the check refuses: `WRITE-001` on `baseUnitId`, message `unitNotFound`, nothing stored, no audit row.
  - **TC4** (integration) An invalid body (blank name, `baseDecimals` 9): `WRITE-001` with the field names; nothing stored.
- **AC2** *Given* an item, *when* it is renamed or deactivated, *then* the version guards the write.
  - **TC5** (integration) Update `name` and `active` with the current version: the result has `version` 2 and the new values; the audit row has before and after.
  - **TC6** (integration) Update with a stale version: `WRITE-002` conflict (the code `executeWrite` uses), the stored item unchanged. An unknown id: not found.
  - **TC7** (integration) The update body can't change the code, base unit, decimals or rounding rule (they are not in the schema; a stored value is unchanged after an update that sends them).
- **AC3** *Given* permissions, *when* a caller lacks one, *then* the write is refused.
  - **TC8** (integration) Without `master-data.item.save` or `.edit`: `AUTH-005`. A branch-assigned user is refused as well (corporate only). Nothing is stored.
  - **TC9** (unit) `permissions` contains the three item keys, each `master-data.item.<action>` with an allowed action, and the old keys are unchanged.
- **AC4** *Given* listeners, *when* an item is written, *then* they run inside the write.
  - **TC10** (integration) A recording listener registered on `ItemChangeListeners` receives, for a create and for an update, one call with `tenantId`, `tx` and `{ item, variant: null }` whose `item` equals the returned data, and the call happens before the commit (the listener reads the item through its own `tx` and finds it; a second connection can't).
  - **TC11** (integration) A listener that throws on an update: the error surfaces, the item keeps its old version and values, no audit row was added. Same for a create: no item row exists.
  - **TC12** (unit) `ItemChangeListeners` calls listeners in registration order, one at a time (the second starts after the first finishes), passes the same input to each, and lets the first error out without calling the rest. With no listener it does nothing.
- **AC5** Checks
  - **TC13** `pnpm exec nx run core-master-data:integration-test --skip-nx-cache`, and lint, typecheck and unit tests of `core-master-data` pass. `pnpm exec nx run platform-write:test` passes (the architecture spec finds no other module writing `master_data` tables).
  - **TC14** `node tools/readability/check-baselines.mjs`, `pnpm readability:knip-jscpd` pass. `core-master-data:build` from clean `dist` folders (the list in MD-T01 TC1) passes.

## Do (in order)

1. Failing unit tests TC9, TC12; then permissions and `item-listeners.ts`.
2. Failing integration tests TC1 to TC8, TC10, TC11; then `deps.ts` and `item.ts`.
3. TC13, TC14.
4. `README.md` and `AGENTS.md`.

## Out of scope

Variant commands and the feed (MD-T01c); reads, screens and import (MD-T02); the host wiring of `isActiveUnit` and of listeners (a later host task; `core/reference` needs a one-function export first, Q-A); blocking deactivation of an item that other modules use (where-used providers belong to those modules); an item "merge"; an outbox (ADR-0027 §6); any inventory code.
