# Lane A: Receiving

Tasks are listed in the order they are built. "After" holds real needs only: a task whose needs are merged can start, whatever stands above it. The rules for every task and what waits are in [the mockup flows plan](../../mockup-flows-plan.md). A test is named after its row, for example `#123 TC1 keeps a trimmed note`.

## RC1: Contract: a note on a goods receipt

- **Tag:** Phase 1. **Covers:** GRN-Confirm "Note".
- **Module:** `core/contracts`
- **Goal:** A goods receipt can carry a short note.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/purchasing-commands.ts`, `src/purchasing-goods-receipt-read.ts`, `tests/`
- **Copy this:** The optional fields that #1541 added to the same two files
- **After:** nothing in this plan
- **Out of scope:** Server and page. A receipt in parts (RP2, RP3).
- **Size:** about 60 lines
- **Review:** Usual review.

| AC  | Given                                                      | When         | Then                           | Test                                      |
| --- | ---------------------------------------------------------- | ------------ | ------------------------------ | ----------------------------------------- |
| AC1 | A draft with a note of 500 characters and spaces around it | It is parsed | The note is kept and trimmed   | TC1 keeps a trimmed note                  |
| AC2 | A draft with a note of 501 characters                      | It is parsed | It is refused, naming the note | TC2 refuses a note that is too long       |
| AC3 | A goods receipt read from before this change               | It is parsed | It parses and the note is null | TC3 reads an older receipt without a note |

## RC2: A goods receipt keeps its note

- **Tag:** Phase 1. **Covers:** GRN-Confirm "Note".
- **Module:** `core/purchasing`
- **Goal:** The note is saved with the draft and never changes after confirm.
- **Contract:** RC1.
- **Generator:** `migration` for the column
- **Files:** `infra/schema.ts` and a new migration (one nullable column), `infra/goods-receipt-repository.ts`, `application/goods-receipt-draft.ts`, `application/read-goods-receipt.ts`, `README.md`
- **Copy this:** The `confirmed_on` column and `infra/migrations/0026_goods_receipt_confirmed_on.sql`
- **After:** RC1
- **Order against other work:** #1554 changes the confirm beside it: the later one rebases. RP12, RP13 and RP14 change `application/goods-receipt-draft.ts` and `application/goods-receipt-confirm.ts` too: the later one rebases. Purchasing migration turns, one schema change at a time: this task first, then RC8, then RP4, then RP5.
- **Out of scope:** Any change to what a confirm posts.
- **Size:** about 150 lines
- **Review:** Usual review.

| AC  | Given                       | When                             | Then                             | Test                             |
| --- | --------------------------- | -------------------------------- | -------------------------------- | -------------------------------- |
| AC1 | A draft receipt             | It is saved with a note          | The read gives the same note     | TC1 saves and reads the note     |
| AC2 | A confirmed receipt         | A save with another note is sent | It is refused and the note stays | TC2 keeps the note after confirm |
| AC3 | A receipt of another tenant | The note is read or saved        | It is not found                  | TC3 isolates the note by tenant  |
| AC4 | A receipt without a note    | It is confirmed                  | It posts exactly as before       | TC4 leaves the posting unchanged |

## RC3: Review page: the note

- **Tag:** Phase 1. **Covers:** GRN-Confirm.
- **Module:** `core/purchasing` (`ui/`)
- **Goal:** A clerk writes the note on the review page.
- **Contract:** RC1.
- **Generator:** none
- **Files:** `ui/review-confirm-cards.tsx`, `ui/receiving-draft.ts`, `ui/memory-purchasing-api.ts`, stories, catalogue keys `purchasing.review.note*`
- **Copy this:** The reason field of `ui/discrepancy-form.tsx`
- **After:** RC2
- **Order against other work:** After #1555, which changes `ui/receiving-draft.ts`. RP32 and RP33 change the review page too: the later one rebases.
- **Out of scope:** "Approve" (W1). "Partial GRN" is RP33, which also owns the test that the choice is turned on.
- **Size:** about 150 lines
- **Review:** Usual review.

| AC  | Given                      | When                       | Then                                         | Test                                    |
| --- | -------------------------- | -------------------------- | -------------------------------------------- | --------------------------------------- |
| AC1 | A draft with a note        | The page is opened again   | The note is there                            | TC1 shows the saved note                |
| AC2 | A note that is being typed | The confirm is refused     | The note is still in the field               | TC2 keeps the note after a refusal      |
| AC3 | A note of 501 characters   | The clerk leaves the field | The field says the limit and nothing is sent | TC3 names the limit of the note         |

## RC4: Contract: an issue flagged on one package

- **Tag:** Phase 1. **Covers:** MOB-Receive "Flag issue"; P05.
- **Module:** `core/contracts`
- **Goal:** The contract carries a flag on one package, with its reason and photos.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/purchasing-package-issue.ts` (new), `src/purchasing-goods-receipt-read.ts`, `src/index.ts`, `tests/`
- **Copy this:** `src/purchasing-package-weight.ts`
- **After:** nothing in this plan
- **Order against other work:** Also changes a file of RC1: the later one keeps both additions.
- **Out of scope:** Server and pages.
- **Size:** about 140 lines
- **Review:** Usual review.

| AC  | Given                                                                             | When         | Then                             | Test                                     |
| --- | --------------------------------------------------------------------------------- | ------------ | -------------------------------- | ---------------------------------------- |
| AC1 | A flag without a `commandId`                                                      | It is parsed | It is refused, naming the field  | TC1 needs a command id                   |
| AC2 | A flag with a goods receipt, a declared package, a reason code and five photo ids | It is parsed | It parses                        | TC2 accepts five photos                  |
| AC3 | A flag with six photo ids or the same id twice                                    | It is parsed | It is refused, naming the photos | TC3 refuses too many or repeated photos  |
| AC4 | A goods receipt read from before this change                                      | It is parsed | Its packages have no flags       | TC4 reads an older receipt without flags |

## RC5: The reasons for a package issue come from the pack

- **Tag:** Phase 1. **Covers:** P05 condition check.
- **Module:** `core/purchasing`
- **Goal:** Purchasing reads its package issue reasons from a pack topic, and says when a pack has none.
- **Contract:** RC4.
- **Generator:** `query` for the reasons
- **Files:** `domain/package-issue-pack.ts` (new), `domain/package-weight-pack.ts` (the topic joins `purchasingPackTopics`), `application/read-package-issue-reasons.ts` (new), `api/receiving-depth.controller.ts`, `index.ts`, `README.md`
- **Copy this:** `domain/package-weight-pack.ts` and the read behind `GET package-weight-reasons`
- **After:** RC4
- **Out of scope:** The words themselves (RC6, RC7). The table (RC8).
- **Size:** about 180 lines
- **Review:** Usual review.

| AC  | Given                                         | When                 | Then                                         | Test                                |
| --- | --------------------------------------------- | -------------------- | -------------------------------------------- | ----------------------------------- |
| AC1 | A pack with the topic `package-issue-reasons` | The reasons are read | Each has its code and words                  | TC1 reads the reasons               |
| AC2 | A pack without the topic                      | The reasons are read | The answer says that flags are not available | TC2 says when a pack has no reasons |
| AC3 | A topic with the same code twice              | The pack is checked  | It is refused, naming the code               | TC3 refuses a repeated reason       |

## RC6: Pack data: package issue reasons for apparel

- **Tag:** Phase 1. **Covers:** P05.
- **Module:** `packs/industry/apparel`
- **Goal:** The apparel pack names its package issue reasons.
- **Contract:** None: the topic of RC5.
- **Generator:** none
- **Files:** `purchasing/package-issue-reasons.json` (new), `i18n/en.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `labelling/label-reprint-reasons.json`
- **After:** RC5
- **Out of scope:** Any code. The reasons are examples until the client confirms them.
- **Size:** about 40 lines
- **Review:** Usual review.

| AC  | Given                                                                     | When                    | Then                       | Test                      |
| --- | ------------------------------------------------------------------------- | ----------------------- | -------------------------- | ------------------------- |
| AC1 | The topic file with four example reasons (damaged, wet, unlabelled, open) | `pnpm packs:check` runs | It passes                  | TC1 passes the pack check |
| AC2 | A reason without its words in `i18n/en.json`                              | `pnpm packs:check` runs | It fails and names the key | TC2 names a missing word  |

## RC7: Pack data: package issue reasons for paints

- **Tag:** Phase 1. **Covers:** P05.
- **Module:** `packs/industry/paints`
- **Goal:** The paints pack names its package issue reasons.
- **Contract:** None: the topic of RC5.
- **Generator:** none
- **Files:** `purchasing/package-issue-reasons.json` (new), `i18n/en.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `labelling/label-reprint-reasons.json`
- **After:** RC5
- **Order against other work:** Shares `i18n/en.json` and `CHANGELOG.md` with the other paints pack tasks: keep both additions.
- **Out of scope:** Any code. The reasons are examples until the client confirms them.
- **Size:** about 40 lines
- **Review:** Usual review.

| AC  | Given                                                                           | When                    | Then                       | Test                      |
| --- | ------------------------------------------------------------------------------- | ----------------------- | -------------------------- | ------------------------- |
| AC1 | The topic file with four example reasons (damaged, leaking, unlabelled, dented) | `pnpm packs:check` runs | It passes                  | TC1 passes the pack check |
| AC2 | A reason without its words in `i18n/en.json`                                    | `pnpm packs:check` runs | It fails and names the key | TC2 names a missing word  |

## RC8: A flagged package is kept with its receipt

- **Tag:** Phase 1. **Covers:** P05.
- **Module:** `core/purchasing`
- **Goal:** A receipt has a table of package issues that only grows.
- **Contract:** RC4.
- **Generator:** `migration` for the table
- **Files:** `infra/schema.ts` table `goods_receipt_package_issue` (append-only), `infra/party-scope.ts` (the new table is `closed`), a new migration, `infra/migration.json`, `infra/package-issue-repository.ts` (new)
- **Copy this:** `infra/package-weight-repository.ts` and its table; `goods_receipt_discrepancy_photo` for the scope
- **After:** RC4
- **Order against other work:** Purchasing migration turn: after RC2. RP4 and RP5 follow this task, one schema change at a time.
- **Out of scope:** The command (RC9). `infra/party-scope.sql-escape.ts` is not changed: it writes the policies of a closed table already. If it had to change, the task stops, because that file needs the CTO office (rule 5).
- **Size:** about 200 lines
- **Review:** An independent review, then **RBP reads it before it is merged**: a new table with its own row-level security.

| AC  | Given                     | When                                              | Then                                                                  | Test                            |
| --- | ------------------------- | ------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------- |
| AC1 | Two tenants with receipts | Each reads and writes flags                       | Neither sees the other's                                              | TC1 passes the two-tenant suite |
| AC2 | A supplier user           | The flags of its own delivery are read or written | Nothing is visible and nothing is stored, as in every receiving table | TC2 is closed to suppliers      |
| AC3 | A stored flag             | The app role updates or deletes it                | The database refuses                                                  | TC3 never changes a stored flag |

## RC9: Flag an issue on one package

- **Tag:** Phase 1. **Covers:** MOB-Receive, GRN-Receiving; P05.
- **Module:** `core/purchasing`
- **Goal:** A receiver records that one package has an issue, with its reason and photos.
- **Contract:** RC4.
- **Generator:** `command` for the flag
- **Files:** `application/flag-package-issue.ts` (new), `application/read-goods-receipt.ts`, `api/receiving-depth.controller.ts`, `README.md`. The permission is the one of weighing a package
- **Copy this:** `application/package-weighing.ts` for the command and `application/goods-receipt-photos.ts` for the photos
- **After:** RC5, RC8
- **Out of scope:** Splitting a line, a claim, blocking the confirm.
- **Size:** about 300 lines
- **Review:** Usual review.

| AC  | Given                                    | When                              | Then                                            | Test                                   |
| --- | ---------------------------------------- | --------------------------------- | ----------------------------------------------- | -------------------------------------- |
| AC1 | An open receipt and a reason of the pack | A package is flagged              | The flag is stored with who and when            | TC1 flags a package                    |
| AC2 | A reason that the pack lacks             | A package is flagged              | It is refused, naming the reason                | TC2 refuses an unknown reason          |
| AC3 | A flag that was already stored           | The same command is sent again    | There is still one flag                         | TC3 stores a repeated command once     |
| AC4 | A confirmed or discarded receipt         | A package is flagged              | It is refused                                   | TC4 refuses a closed receipt           |
| AC5 | A flagged package                        | The receipt is read and confirmed | No quantity differs and the posting is the same | TC5 changes no quantity and no posting |

## RC10: Receiving page: see and add package issues

- **Tag:** Phase 1. **Covers:** GRN-Receiving.
- **Module:** `core/purchasing` (`ui/`)
- **Goal:** The office sees each flagged package while unloading, and can flag one too.
- **Contract:** RC4.
- **Generator:** none
- **Files:** `ui/package-issue-dialog.tsx` (new), `ui/declared-packages.tsx`, `ui/http-purchasing-api.ts`, `ui/memory-receiving-helpers.ts`, stories, catalogue keys `purchasing.packageIssue.*`
- **Copy this:** `ui/package-weight-row.tsx`, and `ui/post-held-command.ts` for a lost answer
- **After:** RC9
- **Order against other work:** After #1555, on the same page. GS22 and GS23 edit `waiting-panel.tsx`, `inbound-cells.tsx` and `memory-purchasing-read-api.ts`: they merge after this task if it is still open. RP31 changes the receiving page too: the later one rebases.
- **Out of scope:** The handheld (FA10, FA11).
- **Size:** about 280 lines
- **Review:** Usual review.

| AC  | Given                                | When                      | Then                                       | Test                                     |
| --- | ------------------------------------ | ------------------------- | ------------------------------------------ | ---------------------------------------- |
| AC1 | A package with a flag and two photos | The page shows            | Its row has the reason and "2 photos"      | TC1 shows the reason and the photo count |
| AC2 | A flag whose answer was lost         | The person sends it again | The same command id is used                | TC2 repeats a lost flag with its id      |
| AC3 | A pack without reasons               | The page shows            | "Flag issue" is turned off with its reason | TC3 turns the action off without reasons |

## RC11: Review page: a flagged package is a finding

- **Tag:** Phase 1. **Covers:** GRN-Confirm.
- **Module:** `core/purchasing` (`ui/`)
- **Goal:** The person who confirms sees every flagged package.
- **Contract:** RC4.
- **Generator:** none
- **Files:** `ui/review-decision-rows.ts`, `ui/review-decision-row-views.tsx`, stories, catalogue keys `purchasing.review.packageIssue*`
- **Copy this:** The row for a package beyond its weight tolerance in `ui/review-decision-rows.ts`
- **After:** RC9
- **Order against other work:** RP32 and RP33 change the review page too: the later one rebases.
- **Out of scope:** A claim from a flag (W8).
- **Size:** about 150 lines
- **Review:** Usual review.

| AC  | Given                                  | When                                  | Then                                                         | Test                            |
| --- | -------------------------------------- | ------------------------------------- | ------------------------------------------------------------ | ------------------------------- |
| AC1 | A receipt with a flagged package       | The review page shows                 | A row names the package, its reason and "No decision needed" | TC1 lists a flagged package     |
| AC2 | A receipt whose only finding is a flag | The clerk looks at the confirm button | It is not blocked by the flag                                | TC2 does not block the confirm  |
| AC3 | A receipt without flags                | The page shows                        | It is as before                                              | TC3 shows nothing without flags |

## RC12: Inbound board and review page can show how postings stand

- **Tag:** Phase 1. **Covers:** GRN-Inbound, GRN-Confirm.
- **Module:** `core/purchasing` (`ui/`)
- **Goal:** Two places that say "no system connected" can show how many documents wait or failed.
- **Contract:** Exists: `integrationBacklogSchema`.
- **Generator:** none
- **Files:** `ui/inbound-tile-ports.ts`, `ui/inbound-summary-tiles.tsx`, `ui/review-confirm-cards.tsx`, stories, catalogue keys `purchasing.postings.*`
- **Copy this:** The `awaitingPutAway` tile and its `TileSource`
- **After:** nothing in this plan
- **Order against other work:** GS22 and GS23 edit `waiting-panel.tsx`, `inbound-cells.tsx` and `memory-purchasing-read-api.ts`: they merge after this task if it is still open. RP32, RP33 and RP34 change the review page and the board too: the later one rebases.
- **Out of scope:** Reading the figure (GP12). The state of one receipt.
- **Size:** about 180 lines
- **Review:** Usual review.

| AC  | Given                                      | When            | Then                                                       | Test                                 |
| --- | ------------------------------------------ | --------------- | ---------------------------------------------------------- | ------------------------------------ |
| AC1 | A source that gives 3 failed and 5 waiting | The board shows | The tile says 3 failed and 5 waiting and links to the runs | TC1 shows the figures                |
| AC2 | No source, because no system is connected  | The board shows | The tile says so, as today                                 | TC2 says when nothing is connected   |
| AC3 | A person without access to the connector   | The board shows | The tile says "no access" and never 0                      | TC3 never shows a zero for no access |
| AC4 | A source that fails                        | The board shows | The tile says so and offers a retry                        | TC4 offers a retry                   |

## RC13: The host loads the package issue reasons

- **Tag:** Phase 1. **Covers:** P05.
- **Module:** `products/loomtiq/apps/api`
- **Goal:** Purchasing gets the reasons of the edition that runs.
- **Contract:** None: the topic of RC5.
- **Generator:** none
- **Files:** `src/modules/pack-source.ts`, `src/modules/ports.ts`, `src/modules/ports.spec.ts`
- **Copy this:** How `packageWeightPackSchema` is loaded in the same files
- **After:** RC5, RC6
- **Out of scope:** The words and the topic itself (RC5, RC6).
- **Size:** about 70 lines
- **Review:** Usual review.

| AC  | Given                                   | When                                    | Then                                             | Test                                  |
| --- | --------------------------------------- | --------------------------------------- | ------------------------------------------------ | ------------------------------------- |
| AC1 | The apparel edition                     | The reasons are read over the API       | Its reasons come back in English                 | TC1 serves the reasons of the edition |
| AC2 | An edition whose pack has no such topic | The API starts and the reasons are read | It starts, and says that flags are not available | TC2 starts without the topic          |
