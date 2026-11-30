# MD-T01c: Item variants: create and update through `@loomtiq/write`, and the paged feed for module copies

Drafted by the task-planner agent (30 Nov 2026).

| Field | Value |
| --- | --- |
| Module | `core/master-data` only |
| Goal | An authorised user can add a variant to an item and change its label, SKU, GTIN or active flag, with the same write guarantees and listener call as items. A module that switches on later can read every item and variant in pages, to fill its copy (ADR-0027 §5) |
| Contract | MD-T00: `createItemVariantSchema`, `updateItemVariantSchema`, `itemVariantSchema`, `itemFeedQuerySchema`, `itemFeedPageSchema`, `itemVariantFeedPageSchema`, `itemMasterMessages` |
| Generator | None. No table changes |
| Copy this | `core/master-data/application/item.ts` (MD-T01b) for the commands and `core/reference/application/units.ts` (`lookupUnits`, `pageOut`) for the paged read. `core/reference/infra/repository.ts` `pageUnits` for a paged query, but this one pages by id, not by number |
| Depends on | MD-T01b merged |
| Size | Medium: about 330 lines. If the diff passes 450 lines, stop and tell the planner |

## Design decisions

1. **Two commands in `application/item-variant.ts`:** `createItemVariant(deps, body)` and `updateItemVariant(deps, id, body)`, entity `item_variant`, permissions `master-data.item.save` and `master-data.item.edit` (variants are part of the item menu; no new keys).
   - **Create:** the item must exist and be active (`invalid('itemId', ...)` with `itemNotFound` or `itemInactive`). Before the insert, check the code under that item and the GTIN in the tenant (`findVariantByCode`, `findVariantByGtin`, new in the repository) and answer `WRITE-001` on `code` or `gtin` with the contract's messages. Keep the command's `uniqueField` (field `code`) for the race where two writes pass the check together.
   - **Update:** `label`, `sku`, `gtin`, `active`, with the version guard. A variant of an inactive item can be deactivated but not activated (assumption; remaining question Q-H).
   - **Listener:** after the write, notify with `change = { item: <the item as ItemData>, variant: <the variant as ItemVariantData> }`. The item is read in the same transaction.
2. **The feed, in `application/item-feed.ts`:** `readItemFeed(caller, query)` and `readItemVariantFeed(caller, query)`. Each parses the query with `itemFeedQuerySchema`, reads rows with `id` greater than `afterId` in id order (UUIDv7 ids are time-ordered), at most `pageSize` rows, and returns `rows` and `nextAfterId` (the last row's id, or null on the last page). One query per page (R23). Inactive rows are included: a copy must hold them too. Reads run in the caller's tenant (`readInTenant`) and need a corporate assignment and `master-data.item.view` (the check `lookupUnits`' admin sibling `listUnits` does). The job's own identity is a remaining question (Q-D).
3. **Repository additions** in `infra/item-repository.ts`: `findVariantByCode(tx, itemId, code)`, `findVariantByGtin(tx, gtin)`, `pageItems(tx, filter)`, `pageVariants(tx, filter)`. No delete.
4. **Exports from `index.ts`:** `createItemVariant`, `updateItemVariant`, `readItemFeed`, `readItemVariantFeed`.

## Files

Create: `application/item-variant.ts`, `application/item-feed.ts`, `tests/integration/item-variant-commands.integration.spec.ts`, `tests/integration/item-feed.integration.spec.ts`.
Change: `infra/item-repository.ts`, `application/deps.ts` only if a helper is missing, `index.ts`, `README.md` (the variant commands and the feed; troubleshooting row for "a variant write is refused for an inactive item"), `AGENTS.md` only if a rule changed.
Don't touch: `infra/schema.ts`, migrations, `project.json`, `tsconfig*.json`, `core/contracts`.

## Acceptance criteria and checks

Name each test `MD-T01c TC<n>` plus the behaviour. Reuse the MD-T01b test helpers (extract them to a shared test file if a second spec needs them; no copying, jscpd).

- **AC1** *Given* an active item, *when* a variant is created, *then* it is stored, audited, returned and announced.
  - **TC1** (integration) The result parses with `itemVariantSchema` (`sku` and `gtin` null by default, `version` 1). One audit row for entity `item_variant`.
  - **TC2** (integration) A recording listener gets one call with `{ item, variant }`, both parsed by the contract, before the commit; a listener that throws leaves no variant row.
  - **TC3** (integration) An unknown item and an item of the other tenant: `WRITE-001` on `itemId`. An inactive item: `WRITE-001` on `itemId` with `itemInactive`.
  - **TC4** (integration) A repeated code under the item: `WRITE-001` on `code`. A repeated GTIN: `WRITE-001` on `gtin`. The same code under another item works.
- **AC2** *Given* a variant, *when* it is changed, *then* the version guards the write.
  - **TC5** (integration) Update label, SKU, GTIN and `active` with the current version: `version` 2, audit before and after, listener called with `{ item, variant }`.
  - **TC6** (integration) A stale version: conflict, stored variant unchanged. Setting a GTIN another variant has: `WRITE-001` on `gtin`. Activating a variant of an inactive item: `WRITE-001` on `active`.
  - **TC7** (integration) Without `master-data.item.save` (create) or `.edit` (update): `AUTH-005`, nothing stored.
- **AC3** *Given* many items and variants, *when* a module reads the feed, *then* it gets everything once, in order, in bounded pages.
  - **TC8** (integration) 5 items (one inactive) with a page size of 2: three pages of 2, 2 and 1 rows; `nextAfterId` is the last id of a full page and null on the last; walking the pages gives every item once in id order, the inactive one included. The same for 7 variants.
  - **TC9** (integration) A query with a page size of 501, or an `afterId` that is not a UUID, is `WRITE-001`. A branch-assigned user, and a corporate user without `master-data.item.view`, are refused. Rows of the other tenant never appear.
  - **TC10** (integration) A page makes one database query for its rows (count the statements with the test's query logger, or assert the repository is called once per page).
- **AC4** Checks
  - **TC11** `pnpm exec nx run core-master-data:integration-test --skip-nx-cache`, lint, typecheck, unit tests; `core-master-data:build` from clean `dist` folders; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.

## Do (in order)

1. Failing integration tests TC1 to TC10, then the repository additions, then `item-variant.ts`, then `item-feed.ts`.
2. TC11, then `README.md`.

## Out of scope

Item commands (MD-T01b); reads for screens, search and lists (MD-T02); the job that calls the feed and writes a module's copy (inventory's `backfillItemCopies` in INV-T11, and the job wiring later); variant axes; deleting a variant; moving a variant to another item.
