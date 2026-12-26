# Lane B: Gate and supplier portal

Tasks are listed in the order they are built. "After" holds real needs only: a task whose needs are merged can start, whatever stands above it. The rules for every task and what waits are in [the mockup flows plan](../../mockup-flows-plan.md). A test is named after its row, for example `#123 TC1 keeps a trimmed note`.

## GP13: Gate page: the posting banner takes counts

- **Tag:** Phase 1. **Covers:** GRN-Gate.
- **Module:** `core/gate` (`ui/`)
- **Goal:** The banner under the page title can say how many postings wait or failed.
- **Contract:** Exists: `integrationBacklogSchema`.
- **Generator:** none
- **Files:** `ui/posting-banner.tsx`, `ui/gate-screen.tsx`, stories, catalogue keys `gate.posting.*`
- **Copy this:** `core/inventory/ui/watch-out-card.tsx`, an alert with a count and an action
- **After:** nothing in this plan
- **Order against other work:** `gate-screen.tsx` is also changed by GS19, GS20, GS33 and GS34: they merge after this task, keeping both additions.
- **Out of scope:** Reading the figure (GP12).
- **Size:** about 90 lines
- **Review:** Usual review.

| AC  | Given                              | When                | Then                                      | Test                               |
| --- | ---------------------------------- | ------------------- | ----------------------------------------- | ---------------------------------- |
| AC1 | Two failed postings                | The gate page shows | The banner says 2 with a link to the runs | TC1 shows the failed postings      |
| AC2 | Nothing failed and nothing waiting | The page shows      | There is no banner                        | TC2 stays quiet when all is posted |
| AC3 | One vehicle's failed posting       | The page shows      | Its line and retry are as before          | TC3 keeps the line of one vehicle  |

## GP12: One reader for how postings stand, given to the board, the review and the gate

- **Tag:** Phase 1. **Covers:** GRN-Inbound, GRN-Confirm, GRN-Gate.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The three places show the same figure from one read.
- **Contract:** Exists: `GET /v1/integration/backlog`.
- **Generator:** none
- **Files:** `src/modules/integration/posting-state.ts` (new), `src/modules/purchasing/inbound-page.tsx`, `src/modules/purchasing/receiving-page.tsx`, `src/modules/gate/gate-page.tsx`, `src/modules/overview/postings-tile.tsx`, specs
- **Copy this:** `src/modules/overview/postings-tile.tsx`, which then uses the same reader
- **After:** RC12, GP13
- **Order against other work:** `gate-page.tsx` is also changed by GS19, GS20, GS21, GS33 and GS34: they merge after this task, keeping both additions.
- **Out of scope:** Drawing it (RC12, GP13).
- **Size:** about 180 lines
- **Review:** Usual review.

| AC  | Given                                                 | When                                                 | Then                                               | Test                                 |
| --- | ----------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------- | ------------------------------------ |
| AC1 | A branch with a connection and three failed documents | The inbound page, the review and the gate are opened | Each shows 3                                       | TC1 gives one figure to three places |
| AC2 | A branch without a connection                         | A page is opened                                     | Nothing is asked again and it says "not connected" | TC2 says when nothing is connected   |
| AC3 | A person who may not see the connector                | A page is opened                                     | It shows "no access"                               | TC3 passes on a missing permission   |

## GP1: Contract: one register over all gate passes

- **Tag:** Mockup. **Covers:** GP-Hub; ADR-0030 D7.
- **Module:** `core/contracts`
- **Goal:** One list describes every gate pass of a branch, inbound and outbound.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/gate-pass-register.ts` (new), `src/index.ts`, `tests/`
- **Copy this:** `src/shipping-dispatch.ts`, the dispatch list
- **After:** nothing in this plan
- **Out of scope:** Holding or turning away a vehicle (W4), approvals (W1), returnable goods (W9).
- **Size:** about 110 lines
- **Review:** Usual review.

| AC  | Given                                          | When            | Then                                                                  | Test                            |
| --- | ---------------------------------------------- | --------------- | --------------------------------------------------------------------- | ------------------------------- |
| AC1 | An inbound and an outbound row                 | They are parsed | Each has its number, direction, vehicle, document, state and instants | TC1 describes both directions   |
| AC2 | A query with a direction, a state and a search | It is parsed    | All three are kept                                                    | TC2 accepts the filters         |
| AC3 | A page token that is not a token               | It is parsed    | It is refused                                                         | TC3 refuses a broken page token |

## GP2: Purchasing lists the inbound passes of a branch

- **Tag:** Mockup. **Covers:** GP-Hub.
- **Module:** `core/purchasing`
- **Goal:** The host can ask purchasing for inbound gate passes, newest first.
- **Contract:** GP1, for the row and the filters.
- **Generator:** `query` for the list
- **Files:** `infra/gate-pass-queries.ts`, `application/list-gate-passes.ts` (new), `index.ts`
- **Copy this:** `application/read-gate-pass.ts`
- **After:** GP1
- **Out of scope:** A route: only the host calls it.
- **Size:** about 130 lines
- **Review:** Usual review.

| AC  | Given                              | When                                          | Then                                             | Test                               |
| --- | ---------------------------------- | --------------------------------------------- | ------------------------------------------------ | ---------------------------------- |
| AC1 | Passes issued at different times   | Passes issued before an instant are asked for | They come newest first, at most as many as asked | TC1 lists passes before an instant |
| AC2 | A pass of another branch or tenant | The passes are read                           | It is left out                                   | TC2 keeps to the branch            |
| AC3 | 50 passes                          | They are read                                 | One statement is used                            | TC3 reads with one statement       |

## GP3: Shipping lists the outbound passes of a branch

- **Tag:** Mockup. **Covers:** GP-Hub.
- **Module:** `core/shipping`
- **Goal:** The host can ask shipping for outbound gate passes, newest first.
- **Contract:** GP1, for the row and the filters.
- **Generator:** `query` for the list
- **Files:** `infra/dispatch-queries.ts`, `application/list-gate-passes.ts` (new), `index.ts`
- **Copy this:** `application/read-dispatches.ts`
- **After:** GP1
- **Order against other work:** `infra/dispatch-queries.ts` is also near #1556: the later one rebases.
- **Out of scope:** A route: only the host calls it.
- **Size:** about 130 lines
- **Review:** Usual review.

| AC  | Given                                  | When                                          | Then                                                    | Test                               |
| --- | -------------------------------------- | --------------------------------------------- | ------------------------------------------------------- | ---------------------------------- |
| AC1 | Dispatches with passes                 | Passes issued before an instant are asked for | They come newest first with their customer and dispatch | TC1 lists passes before an instant |
| AC2 | A cancelled dispatch                   | The passes are read                           | Its pass is there with the state "cancelled"            | TC2 keeps a cancelled pass         |
| AC3 | A dispatch of another branch or tenant | The passes are read                           | It is left out                                          | TC3 keeps to the branch            |

## GP4: The gate reads one register from two sources

- **Tag:** Mockup. **Covers:** GP-Hub.
- **Module:** `core/gate`
- **Goal:** The register merges inbound and outbound passes and says where each vehicle is.
- **Contract:** GP1.
- **Generator:** `query` for the register
- **Files:** `application/read-pass-register.ts` (new), `application/ports.ts` (two optional ports), `api/gate.controller.ts`, `domain/name.ts`, `README.md`
- **Copy this:** `application/arrivals.ts`, and `domain/page-cursor.ts` for the paging
- **After:** GP1
- **Order against other work:** `application/ports.ts`, `api/gate.controller.ts` and `domain/name.ts` are also changed by GS7, GS8, GS9, GS10, GS12, GS26, GS28, GS37, GS38 and GS40: one at a time, keep both additions.
- **Out of scope:** A pass table of its own.
- **Size:** about 260 lines
- **Review:** Usual review.

| AC  | Given                                                                | When                       | Then                                               | Test                                   |
| --- | -------------------------------------------------------------------- | -------------------------- | -------------------------------------------------- | -------------------------------------- |
| AC1 | 30 inbound and 30 outbound passes issued in turn                     | Three pages of 20 are read | The order is one, without a gap or a repeat        | TC1 pages over both kinds              |
| AC2 | A pass with an open visit, one with a closed visit and one with none | The register is read       | They are on site, left and issued                  | TC2 works out where the vehicle is     |
| AC3 | No outbound source                                                   | The register is read       | It lists the inbound passes only                   | TC3 works without shipping             |
| AC4 | A page of 50 rows                                                    | It is read                 | The number of statements is the same as for 5 rows | TC4 reads a fixed number of statements |
| AC5 | A person without `gate.visit.view`                                   | The register is read       | It is refused                                      | TC5 needs the gate permission          |

## GP5: The host gives the gate its two pass sources

- **Tag:** Mockup. **Covers:** GP-Hub.
- **Module:** `products/loomtiq/apps/api`
- **Goal:** The register works in the running app.
- **Contract:** None: the ports of GP4.
- **Generator:** none
- **Files:** `src/modules/ports.ts`, `src/modules/ports.spec.ts`, one integration spec in `src/integration/`
- **Copy this:** How `lookupExpectedReceipts` is wired in the same file
- **After:** GP2, GP3, GP4
- **Order against other work:** `ports.ts` is also changed by #1517, #1518 and #1557: one at a time, keep both additions. Order: #1517, #1518, #1557, then this task, then GS17, each task keeping the others' additions.
- **Out of scope:** Logic: the host only wires.
- **Size:** about 90 lines
- **Review:** Usual review.

| AC  | Given                               | When                            | Then                      | Test                            |
| --- | ----------------------------------- | ------------------------------- | ------------------------- | ------------------------------- |
| AC1 | A branch with one pass of each kind | `GET` of the register is called | Both are listed           | TC1 serves both kinds           |
| AC2 | An edition without shipping         | The register is called          | Inbound passes are listed | TC2 serves inbound passes alone |

## GP6: Gate pass register screen

- **Tag:** Mockup. **Covers:** GP-Hub.
- **Module:** `core/gate` (`ui/`)
- **Goal:** A gate officer sees the register with its tabs, tiles and the selected pass.
- **Contract:** GP1.
- **Generator:** `screen` for the register
- **Files:** `ui/pass-register-screen.tsx` (new), `ui/pass-register-table.tsx` (new), `ui/pass-register-card.tsx` (new), `ui/gate-api.ts`, `ui/http-gate-api.ts`, `ui/memory-gate-api.ts`, stories, catalogue keys `gate.register.*`
- **Copy this:** `core/shipping/ui/dispatch-board.tsx`
- **After:** GP4
- **Out of scope:** Approve, reject, approval rules, a pass without a dispatch.
- **Size:** about 380 lines
- **Review:** Usual review.

| AC  | Given                                                      | When                       | Then                                                                     | Test                         |
| --- | ---------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------ | ---------------------------- |
| AC1 | Passes of both kinds                                       | The tab Outbound is chosen | Only outbound passes are listed                                          | TC1 filters by tab           |
| AC2 | A pass in the list                                         | It is selected             | The card shows vehicle, driver, seal and document, with a link and Print | TC2 shows the selected pass  |
| AC3 | The tiles "Waiting for approval" and "Returnable not back" | The screen shows           | Each has a dash and its reason                                           | TC3 says why a tile is empty |
| AC4 | A read that fails                                          | The screen shows           | It says so and offers a retry                                            | TC4 offers a retry           |

## GP7: Web page for the gate pass register

- **Tag:** Mockup. **Covers:** GP-Hub.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The register has a page, an address and a menu entry.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/gate/pass-register-page.tsx` (new), `src/modules/registry.ts`, `src/modules/shipping-routes.ts`, page specs
- **Copy this:** `src/modules/shipping/dispatches-page.tsx`
- **After:** GP5, GP6
- **Out of scope:** The dispatch board stays where it is.
- **Size:** about 120 lines
- **Review:** Usual review.

| AC  | Given                                | When                                      | Then                                       | Test                                  |
| --- | ------------------------------------ | ----------------------------------------- | ------------------------------------------ | ------------------------------------- |
| AC1 | A tab and a search                   | The page is loaded again from its address | Both are still chosen                      | TC1 keeps the filters in the address  |
| AC2 | A person without the gate permission | The page is opened                        | Access is denied and the menu has no entry | TC2 hides the page without permission |
| AC3 | The finished page                    | It is compared                            | The picture is on the issue                | TC3 matches GP-Hub                    |

## GP8: Contract: a supplier reads one of its orders

- **Tag:** Mockup. **Covers:** SUP-Home.
- **Module:** `core/contracts`
- **Goal:** The portal contract has the lines of one order.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/supplier-portal.ts`, `tests/`
- **Copy this:** `supplierPortalPaths` and the home read in the same file
- **After:** nothing in this plan
- **Out of scope:** Accepting an order (W2). The price of a line is SP1, which adds the field and its test.
- **Size:** about 70 lines
- **Review:** Usual review.

| AC  | Given                              | When         | Then                                                                | Test                    |
| --- | ---------------------------------- | ------------ | ------------------------------------------------------------------- | ----------------------- |
| AC1 | An order with two lines            | It is parsed | Each line has the ordered, received and open quantity with its unit | TC1 describes the lines |

## GP9: A supplier reads one of its orders

- **Tag:** Mockup. **Covers:** SUP-Home.
- **Module:** `core/purchasing`
- **Goal:** A supplier user reads the lines of its own confirmed order.
- **Contract:** GP8.
- **Generator:** `query` for the order
- **Files:** `application/read-supplier-order.ts` (new), `infra/supplier-portal-queries.ts`, `api/supplier-portal.controller.ts`
- **Copy this:** `application/read-supplier-portal-home.ts`
- **After:** GP8
- **Out of scope:** Everything in W2. The price of a line is SP2.
- **Size:** about 200 lines
- **Review:** An independent review of the supplier scope.

| AC  | Given                                                               | When                       | Then                                                 | Test                                     |
| --- | ------------------------------------------------------------------- | -------------------------- | ---------------------------------------------------- | ---------------------------------------- |
| AC1 | A confirmed order of the supplier                                   | It is read                 | Its lines have ordered, received and open quantities | TC1 reads an order of its own            |
| AC2 | An order of another supplier, or of a branch it does not deliver to | It is read                 | It is "not found"                                    | TC2 hides the orders of others           |
| AC3 | A draft or cancelled order                                          | It is read                 | It is "not found"                                    | TC3 hides an order that is not confirmed |
| AC4 | A staff user                                                        | The portal route is called | It is refused                                        | TC4 is closed to staff                   |

## GP10: Supplier screens: the order, and an upload text that fits

- **Tag:** Mockup. **Covers:** SUP-Home, SUP-PackingList.
- **Module:** `core/purchasing` (`ui/`)
- **Goal:** A supplier opens an order from its home, and the upload dialog no longer asks it to choose a supplier.
- **Contract:** GP8.
- **Generator:** none
- **Files:** `ui/supplier-order-screen.tsx` (new), `ui/supplier-home-tables.tsx`, `ui/packing-list-upload.tsx`, `ui/supplier-portal-api.ts`, `ui/http-supplier-portal-api.ts`, `ui/memory-supplier-portal-api.ts`, stories, catalogue keys `purchasing.supplierPortal.order.*`
- **Copy this:** `ui/purchase-order-detail.tsx`
- **After:** GP9
- **Out of scope:** Accept, reject, revisions. The price column is SP3.
- **Size:** about 260 lines
- **Review:** Usual review.

| AC  | Given                           | When                  | Then                                                 | Test                                       |
| --- | ------------------------------- | --------------------- | ---------------------------------------------------- | ------------------------------------------ |
| AC1 | An order on the supplier home   | It is opened          | Its lines and open quantities show                   | TC1 opens an order                         |
| AC2 | A supplier in the upload dialog | Nothing is chosen yet | The text asks for the arrival date and the file only | TC2 does not ask a supplier for a supplier |
| AC3 | An order that is not found      | Its address is opened | The page says so with a way back                     | TC3 says when an order is not found        |

## GP11: Supplier route for one order

- **Tag:** Mockup. **Covers:** SUP-Home.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The order page has an address that only suppliers can open.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/supplier-routes.ts`, a page file beside the other supplier pages, specs
- **Copy this:** The gate pass route in `src/modules/supplier-routes.ts`
- **After:** GP10
- **Out of scope:** Everything in W2.
- **Size:** about 60 lines
- **Review:** Usual review.

| AC  | Given           | When                               | Then             | Test                     |
| --- | --------------- | ---------------------------------- | ---------------- | ------------------------ |
| AC1 | A supplier user | The address of its order is opened | The page shows   | TC1 opens for a supplier |
| AC2 | A staff user    | The address is opened              | Access is denied | TC2 is closed to staff   |

## GP14: Reset the password of a supplier user from the invite dialog

- **Tag:** Mockup. **Covers:** ACC-SupplierInvite.
- **Module:** `core/access` (`ui/`)
- **Goal:** A buyer gives a supplier user a new temporary password without leaving the page.
- **Contract:** Exists: the reset command and its route.
- **Generator:** none
- **Files:** `ui/supplier-invite-dialog.tsx`, `ui/supplier-invite-model.ts`, stories, catalogue keys `access.supplierInvite.reset*`
- **Copy this:** `ui/use-password-reset.ts` as the Users page uses it
- **After:** nothing in this plan
- **Out of scope:** Any change to sign-in or to the reset itself. Messages (W2).
- **Size:** about 180 lines
- **Review:** An independent review, then **RBP reads it before it is merged**: it touches sign-in.

| AC  | Given                                  | When                        | Then                                                      | Test                                |
| --- | -------------------------------------- | --------------------------- | --------------------------------------------------------- | ----------------------------------- |
| AC1 | A supplier user who was invited before | "Reset password" is pressed | The identity check is asked, then the password shows once | TC1 resets after the identity check |
| AC2 | A person without the reset permission  | The dialog shows            | The button is turned off with its reason                  | TC2 needs the reset permission      |
| AC3 | A reset whose answer was lost          | It is sent again            | The password is not reset twice                           | TC3 resets once                     |
| AC4 | A shown password                       | The dialog is closed        | It is in no address, log or stored state                  | TC4 forgets the password            |
