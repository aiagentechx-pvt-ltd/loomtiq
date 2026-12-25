# Lane B: Gate and supplier portal

Folders: `core/gate`, the supplier-portal files of `core/purchasing`, the invite dialog of `core/access`. Tasks are listed in the order they are built. The plan, the rules for every task and what waits for the owner are in [the mockup flows plan](../../mockup-flows-plan.md).

## B1: Contracts for a held vehicle and the gate pass register

- **Tag:** Phase 1. **Covers:** GRN-Gate, GP-Hub, MOB-GatePass.
- **Module:** core/contracts
- **Goal:** The contract describes a vehicle held at the gate until it is let in or turned away, and one register over all gate passes.
- **Contract:** This task is the contract.
- **Generator:** None
- **Files:** new `core/contracts/src/gate-held-vehicle.ts`, new `gate-pass-register.ts`, `index.ts`, tests
- **Copy this:** `core/contracts/src/gate-visit-commands.ts` and `shipping-dispatch.ts`
- **Depends on:** nothing in this plan
- **Out of scope:** Approvals, returnable goods, docks.
- **Size:** S, about 150 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Holding a vehicle needs a `commandId`, a vehicle, a reason code and optionally a driver, expected receipts and a note.
2. **TC2** Closing a hold is either "let in" or "turned away"; turning away needs a reason.
3. **TC3** A register row carries the pass number, direction, vehicle, the document it belongs to, its state and the instants; the filter takes direction, state and a search.
4. **TC4** No command carries an instant.

## B2: A vehicle can be held at the gate, let in or turned away

- **Tag:** Phase 1. **Covers:** GRN-Gate "Reject vehicle"; P04, gate G1.
- **Module:** core/gate
- **Goal:** A guard records a vehicle that may not enter yet, with the reason, and later lets it in or turns it away.
- **Contract:** From B1.
- **Generator:** `migration` for the table
- **Files:** `infra/schema.ts` table `held_vehicle` with its migrations, `infra/held-vehicle-repository.ts`, `application/hold-vehicle.ts`, `close-held-vehicle.ts`, `read-held-vehicles.ts`, `api/gate.controller.ts`, `README.md`
- **Copy this:** `application/gate-in.ts` and `gate-out.ts`
- **Depends on:** B1
- **Out of scope:** Dock slots, approvals, messages, making a hold mandatory.
- **Size:** M, up to 400 lines
- **Review:** Adds a table with its own row-level security. A separate reviewer reads it, and RBP reads it before it is merged.

Acceptance tests:

1. **TC1** A held vehicle is listed with how long it waits, from the instant the server recorded.
2. **TC2** It changes once: a second close is refused.
3. **TC3** Letting it in records nothing about the visit: the gate-in stays its own command, and a gate visit still changes only at gate-out.
4. **TC4** A vehicle without any expected receipt can be held (gate G1).
5. **TC5** The same command sent twice records once.
6. **TC6** The two-tenant suite passes, and another branch does not see the vehicle.

## B3: Gate page: hold, let in and turn away

- **Tag:** Phase 1. **Covers:** GRN-Gate.
- **Module:** core/gate (ui)
- **Goal:** The gate page offers "Hold" and "Reject vehicle", and lists the vehicles that wait.
- **Contract:** From B1.
- **Generator:** None
- **Files:** `ui/gate-in-footer.tsx`, new `ui/held-vehicles-table.tsx`, `ui/gate-api.ts`, `http-gate-api.ts`, `memory-gate-api.ts`, `ui/posting-banner.tsx`, stories, catalogue keys `gate.held.*`; the page in `apps/web/src/modules/gate/gate-page.tsx`
- **Copy this:** `ui/on-site-table.tsx` and `ui/gate-out-card.tsx`
- **Depends on:** B2
- **Out of scope:** Docks, plate reading, weighbridge link.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** "Reject vehicle" asks for a reason and records the vehicle as turned away.
2. **TC2** "Hold" adds the vehicle to the waiting list with its reason and a running wait.
3. **TC3** "Let in" fills the gate-in form with the vehicle, driver and expected receipts of the hold.
4. **TC4** A lost answer sent again records once.
5. **TC5** Someone without the save permission sees the list and no actions.
6. **TC6** In a branch with a connection the banner shows how many postings wait or failed, not "Not connected" (same source as A6).

## B4: One register over inbound and outbound gate passes

- **Tag:** Mockup. **Covers:** GP-Hub register; ADR-0030 D7.
- **Module:** core/gate, wired in products/loomtiq/apps/api
- **Goal:** One read lists every gate pass of the branch, inbound and outbound, with where its vehicle is.
- **Contract:** From B1.
- **Generator:** None
- **Files:** `application/read-pass-register.ts`, `application/ports.ts`, `api/gate.controller.ts`; ports wired in `apps/api/src/modules/ports.ts` from purchasing and shipping; a small list read in `core/purchasing/infra/gate-pass-queries.ts`
- **Copy this:** `application/arrivals.ts` for a port, and the dispatch list of `core/shipping`
- **Depends on:** B1
- **Out of scope:** A new pass table, approvals, returnable passes, passes between units.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Inbound passes show their expected receipt and supplier; outbound passes show their dispatch and customer.
2. **TC2** The state is worked out: issued, on site, left, or cancelled.
3. **TC3** The list is paged across both kinds in one order, without a gap or a repeat.
4. **TC4** The number of statements does not grow with the rows.
5. **TC5** Without shipping switched on, the register lists inbound passes only.
6. **TC6** Gate imports neither purchasing nor shipping.

## B5: Gate passes page with the register

- **Tag:** Mockup. **Covers:** GP-Hub.
- **Module:** core/gate (ui)
- **Goal:** The gate passes page shows the register, its tabs and the tiles that can be counted today.
- **Contract:** From B1.
- **Generator:** None
- **Files:** new `ui/pass-register-screen.tsx` with its table, tiles and side card, stories; `apps/web/src/modules/gate/`, its route; catalogue keys `gate.register.*`
- **Copy this:** `core/shipping/ui/dispatch-board.tsx`
- **Depends on:** B4
- **Out of scope:** Approve and reject, approval rules, outbound passes without a dispatch.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Tabs Inbound, Outbound and All filter the list, and the address keeps the tab and the search.
2. **TC2** The tiles show inbound today and outbound today; "Waiting for approval" and "Returnable not back" are turned off with their reasons.
3. **TC3** Selecting a pass shows its vehicle, driver, seal and document, with a link to it and Print.
4. **TC4** The page is compared with `design/screens/GP-Hub.dc.html` in a side-by-side picture.

## B6: Supplier portal: the details of an order

- **Tag:** Mockup. **Covers:** SUP-Home, SUP-PackingList.
- **Module:** core/purchasing (supplier portal)
- **Goal:** A supplier opens one of its orders and sees the lines, what is received and what is still open.
- **Contract:** Part of this task: `core/contracts/src/supplier-portal.ts` gains the order detail (merge that commit first in its own pull request).
- **Generator:** None
- **Files:** `application/read-supplier-order.ts`, `infra/supplier-portal-queries.ts`, `api/supplier-portal.controller.ts`, `ui/supplier-home-screen.tsx`, new `ui/supplier-order-screen.tsx`, `apps/web/src/modules/supplier-routes.ts`
- **Copy this:** `application/read-supplier-portal-home.ts`
- **Depends on:** B5
- **Out of scope:** Accepting or rejecting, revisions, messages (all wait for a change to ADR-0031).
- **Size:** M, up to 400 lines
- **Review:** A separate reviewer checks the supplier scope before it is merged.

Acceptance tests:

1. **TC1** A supplier sees the lines of its own confirmed order with ordered, received and open quantities.
2. **TC2** An order of another supplier, or of a branch the supplier does not deliver to, is "not found".
3. **TC3** Prices show only when the order has them, with their currency.
4. **TC4** The upload dialog no longer asks a supplier to choose a supplier: its text names the arrival date and the file.
5. **TC5** The route is on the supplier list and closed to staff keys.

## B7: Reset the password of a supplier user from the invite page

- **Tag:** Mockup. **Covers:** ACC-SupplierInvite.
- **Module:** core/access (ui)
- **Goal:** After an invitation that was already made, the buyer can issue a new temporary password from the same page.
- **Contract:** None: the reset command and its route exist.
- **Generator:** None
- **Files:** `core/access/ui/` (the supplier invite dialog), `apps/web/src/modules/access/supplier-invite-page.tsx`
- **Copy this:** The reset on the Users page
- **Depends on:** B6
- **Out of scope:** E-mail or text message invitations, any change to sign-in itself.
- **Size:** S, about 200 lines
- **Review:** Touches sign-in: a separate reviewer reads it, and RBP reads it before it is merged.

Acceptance tests:

1. **TC1** In the "already invited" state, "Reset password" asks for the identity check and shows the new password once.
2. **TC2** Without the reset permission it is turned off with its reason.
3. **TC3** A double press resets once.
4. **TC4** The password is in no log, no address and no stored state.
