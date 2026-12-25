# Lane A: Receiving

Folders: `core/purchasing` (staff side). Tasks are listed in the order they are built. The plan, the rules for every task and what waits for the owner are in [the mockup flows plan](../../mockup-flows-plan.md).

## A1: Contracts for the receipt note, the partial receipt and package issues

- **Tag:** Phase 1. **Covers:** GRN-Confirm, GRN-Receiving, MOB-Receive; P05.
- **Module:** core/contracts
- **Goal:** The contract carries a note on a goods receipt, a choice to keep the delivery open at confirm, and an issue flagged on one package.
- **Contract:** This task is the contract. Optional fields with defaults, so existing clients keep working.
- **Generator:** None
- **Files:** `core/contracts/src/purchasing-commands.ts`, `purchasing-goods-receipt-read.ts`, new `purchasing-package-issue.ts`, `index.ts`, tests beside them
- **Copy this:** `core/contracts/src/purchasing-package-weight.ts`
- **Depends on:** nothing in this plan
- **Out of scope:** Server, tables and screens.
- **Size:** S, about 150 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** A goods receipt note is trimmed text of at most 500 characters, or null; a longer one is refused with a message.
2. **TC2** A confirm without `keepsDeliveryOpen` parses as false.
3. **TC3** Flagging a package needs a `commandId`, a goods receipt, a declared package, a reason code and up to five photo ids; a missing `commandId` is refused.
4. **TC4** The goods receipt read gives the note, whether the delivery stays open and the flagged issues of each package; a read made before this change still parses.

## A2: A goods receipt keeps a note, and can be confirmed with the rest still to come

- **Tag:** Phase 1. **Covers:** GRN-Confirm "Partial GRN"; P05a, partial and split receipts.
- **Module:** core/purchasing
- **Goal:** A clerk confirms what arrived now, and the same delivery stays on the inbound board for the packages that are still to come.
- **Contract:** From A1.
- **Generator:** None
- **Files:** `infra/schema.ts` and a new migration (two nullable columns), `application/goods-receipt-draft.ts`, `application/goods-receipt-confirm.ts`, `infra/read-stage-queries.ts`, `domain/inbound-stage.ts`, `README.md`
- **Copy this:** The `confirmed_on` column and its migration `0026_goods_receipt_confirmed_on.sql`
- **Depends on:** A1
- **Out of scope:** Backorder documents, claims, two vehicles unloading at the same time. The posting itself does not change.
- **Size:** M, up to 400 lines
- **Review:** **RBP reads it before it is merged**, after an independent stock review: it is on the path that confirms a receipt. It starts after #1407.

Acceptance tests:

1. **TC1** A receipt confirmed without the choice behaves as today: the delivery is confirmed and leaves the active board.
2. **TC2** A receipt confirmed with the delivery kept open posts the counted quantities once; the delivery stays on the active board and shows what is still expected.
3. **TC3** A second goods receipt can be started on that delivery, and its expected quantities leave out the packages already received.
4. **TC4** A package received on the first receipt is refused on the second.
5. **TC5** The same confirm sent twice posts once.
6. **TC6** The note is stored with the draft, and cannot change after confirm.

## A3: Review page: partial goods receipt and the note

- **Tag:** Phase 1. **Covers:** GRN-Confirm.
- **Module:** core/purchasing (ui)
- **Goal:** The review page offers "Partial GRN" and a note, as the mockup shows.
- **Contract:** From A1.
- **Generator:** None
- **Files:** `ui/review-confirm-cards.tsx`, `ui/review-actions.tsx`, `ui/memory-purchasing-api.ts`, stories, catalogue keys `purchasing.review.*` in every language
- **Copy this:** `ui/review-confirm-cards.tsx` as it is (both choices are drawn, one is turned off)
- **Depends on:** A2
- **Out of scope:** Reject GRN, claims, the approval list.
- **Size:** S, about 250 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** With packages missing, "Partial GRN" can be chosen and names how many packages stay open.
2. **TC2** With nothing missing, "Partial GRN" is turned off with its reason.
3. **TC3** The confirm button says which kind of receipt it confirms.
4. **TC4** The note is saved with the draft and shows after a reload.
5. **TC5** A refused confirm keeps the choice and the note.

## A4: Flag an issue on one package while unloading

- **Tag:** Phase 1. **Covers:** MOB-Receive "Flag issue", GRN-Receiving; P05 condition check with photo.
- **Module:** core/purchasing, with its pack data
- **Goal:** A receiver flags one package as damaged, wet, unlabelled and so on, with photos, and the flag is kept with the receipt.
- **Contract:** From A1. The reasons come from a new pack topic `package-issue-reasons`.
- **Generator:** `migration` for the table
- **Files:** `domain/package-issue-pack.ts`, `infra/` table `goods_receipt_package_issue` (append-only) with its migrations and party scope, `application/flag-package-issue.ts`, `api/receiving-depth.controller.ts`; `packs/industry/*/purchasing/package-issue-reasons.json`; `tools/packs` only if the check does not find the topic by itself
- **Copy this:** `application/package-weighing.ts`, `domain/package-weight-pack.ts`, `infra/package-weight-repository.ts`
- **Depends on:** A1, A2
- **Out of scope:** Splitting a line by itself, claims, blocking the confirm. The schema is core; the data file goes in both `packs/industry/apparel` and `packs/industry/paints` with its words in `i18n/en.json` and a CHANGELOG line. No industry word in `core/`.
- **Size:** M, up to 400 lines
- **Review:** Adds a table with its own row-level security. A separate reviewer reads it, and RBP reads it before it is merged.

Acceptance tests:

1. **TC1** A flag with a reason from the pack is stored with who and when; a reason the pack lacks is refused by name.
2. **TC2** The same command sent twice stores one flag.
3. **TC3** A flag on a confirmed or discarded receipt is refused.
4. **TC4** A flag changes no counted quantity and posts nothing.
5. **TC5** Another tenant, and a supplier user, cannot read or write the flag (two-tenant and party-scope suites).
6. **TC6** With a pack that has no such topic, the read says that flags are not available and nothing else changes.
7. **TC7** `pnpm packs:check` passes for both packs.

## A5: Receiving and review pages show flagged packages

- **Tag:** Phase 1. **Covers:** GRN-Receiving, GRN-Confirm.
- **Module:** core/purchasing (ui)
- **Goal:** The office sees each flagged package with its reason and photos, and can flag one too.
- **Contract:** From A1.
- **Generator:** None
- **Files:** `ui/receiving-lines-table.tsx` or the packages section beside it, `ui/review-decision-rows.ts`, `ui/review-decision-row-views.tsx`, memory API, stories, catalogue keys `purchasing.packageIssue.*`
- **Copy this:** How a package beyond its weight tolerance shows as a finding in `ui/review-decision-rows.ts`
- **Depends on:** A4
- **Out of scope:** The handheld (E6).
- **Size:** S, about 300 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** A flagged package shows its reason and photo count on the receiving page.
2. **TC2** On the review page it is a finding row that says "No decision needed".
3. **TC3** Flagging from the page sends one command, also after a lost answer.
4. **TC4** Without reasons in the pack the action is turned off with its reason.

## A6: Inbound board and review page show the state of postings to the connected system

- **Tag:** Mockup. **Covers:** GRN-Inbound, GRN-Confirm.
- **Module:** products/loomtiq/apps/web, with the props of core/purchasing (ui)
- **Goal:** A branch with a connection sees how many documents wait or failed. Today both places always say that no system is connected.
- **Contract:** None. `integrationBacklogSchema` and `GET /v1/integration/backlog` exist.
- **Generator:** None
- **Files:** `core/purchasing/ui/inbound-summary-tiles.tsx`, `inbound-tile-ports.ts`, `review-confirm-cards.tsx`, `apps/web/src/modules/purchasing/inbound-page.tsx`, `receiving-page.tsx`
- **Copy this:** `apps/web/src/modules/overview/postings-tile.tsx`
- **Depends on:** A5
- **Out of scope:** The status of one receipt, retries from the board.
- **Size:** S, about 250 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** In a branch with a connection and three failed documents the tile shows 3 and links to the runs page.
2. **TC2** In a branch without a connection the tile says so, as today.
3. **TC3** A person who may not read the connector sees that they have no access, not a zero.
4. **TC4** When the figure cannot be read, the tile says so and offers a retry.
5. **TC5** Purchasing still imports no other module.
