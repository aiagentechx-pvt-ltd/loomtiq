# ADR-0038: Shelf life and first expired, first out: expiry worked out, short life refused, expired stock never used

|           |                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 25 Dec 2026**: D1 to D7 as written, and the default for every question in "Decisions on open questions"; **clarified 26 Dec 2026**: the day a worked-out expiry counts from, and a refused receipt that is sent again                                                                                                                                                |
| Builds on | [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) §1 (eligibility, order, override), [ADR-0027](0027-item-master-in-master-data.md) decision 2 (the tracking policy is inventory data), [ADR-0028](0028-inventory-tracking-m2.md) D3 (lots and their dates), [ADR-0030](0030-shipping-dispatch-and-gate-out.md) (dispatch and gate-out), [paints edition plan](../paints-edition-plan.md) §6 and §7 |
| Changes   | Builds gap G16 of the [product scope](../inventory-product-scope.md). Refines ADR-0011 §1: which day "remaining shelf life" is judged on, and adds the order `first_expired`                                                                                                                                                                                                                                     |
| Unblocks  | Lane S of the paints edition plan                                                                                                                                                                                                                                                                                                                                                                                |

## Context

Goods that age need three things: a date they expire on, a refusal once it has passed, and a rule that uses the oldest first. A lot can hold the date, and nothing more is built. What the code does today, checked in the repository:

- **A lot has manufacture, expiry and retest dates** (`core/inventory/infra/schema.ts`), all optional. They are set when the lot is made and never updated. A receipt that joins a lot must agree with every date it states (ADR-0028 D3).
- **The tracking policy is one row per item**, with `lot_tracked` and `expiry_required`. When `expiry_required` is on, every receipt line that states no expiry date is refused, even when its lot exists and has one.
- **Allocation knows one order, `first_in`, and one consistency rule, `none`** (`core/inventory/domain/allocation-policy.ts`). A candidate carries no expiry date.
- **ADR-0011 §1 already decides the eligibility filters** "not expired", "not past its retest date" and a minimum remaining life. None is built, so expired stock can be allocated, issued and shipped today.
- **Allocation serves material requests only.** A dispatch does not allocate: a person picks units or lines (ADR-0030 D4). Allocation also skips stock inside a handling unit.
- **A dispatch has a `business_date`**, which the server sets to the branch's date when the dispatch is created. It has no planned date. Gate-out reads the branch's date again on the day the goods leave.
- **A goods receipt passes no lot to inventory.** Its line has a lot code, which reaches only the inspection request (`core/purchasing/application/received-unit-posting.ts`). It has no dates, and the lot's attributes are not saved. Confirming a receipt of a lot-tracked item is therefore refused today with `lot_required`. Inventory's own receipt command accepts a lot with its dates.
- The plan says life left is checked "at dispatch". ADR-0011 says "at the demand's required date". D4 settles it.

## Decision

### D1. Shelf life is a value on the item's tracking policy

- Two nullable fields: an amount, a whole number above zero, and a unit, `day` or `month`. Months are calendar months.
- It is inventory data, keyed by the item's id. This ADR then does not wait for ADR-0036.
- An item needs lot tracking to have a shelf life. The save refuses it otherwise.
- Changing it affects lots made afterwards. A lot keeps the date it was given.

### D2. A lot's expiry date is worked out once, when the lot is made

The first of these that applies:

1. the date the label or the command states;
2. the manufacture date plus the shelf life;
3. the receipt's business date plus the shelf life, for bought goods whose label has neither date. This never applies to an opening balance: old stock would get a full new life. An opening lot needs a stated expiry or manufacture date when its item has a shelf life. The day counted from is never after the branch's date today, so a receipt dated ahead gives a lot no extra life (clarified 26 Dec 2026).

The rules:

- **The date is a business date at the branch** (rule 4). A month is added to the calendar month. When the day does not exist there, the expiry is that month's last day: 31 August plus six months is 28 February, or 29 in a leap year.
- **The expiry date is the last day the stock may be used.** Stock is expired when that date is before the day it is judged on.
- **The lot records where its date came from:** stated, from manufacture, or from receipt.
- The calculation runs before the `expiry_required` check, so an item with a shelf life passes it. That check moves to the lot itself: a line that joins a lot with an expiry date passes without stating it.
- **A calculated date is never compared.** A second delivery that joins the lot and states no date keeps the lot's date. Only a stated date must agree, as today.
- With no shelf life and no stated date, a lot has no expiry, as today.

### D3. Shelf life belongs to what is made, not to where it lies

A frozen version of a chilled product is a different item, because the policy is kept per item. A production step makes it, with a new lot and a new expiry. Moving stock into a freezer changes no date. A thaw, or a cold-chain break that shortens life, is left out.

### D4. Two minimums, both data

**Life left** is the number of days from the day it is judged on to the expiry date. A minimum may be in days or in months. In months, the test is whether the judged day plus the minimum is no later than the expiry date.

- **At receipt, per item.** The policy holds the least life accepted. A setting says whether short life is a warning or a refusal; the default is a warning. A warned receipt is posted only when the person confirms the line, and the confirmation is in the audit entry. Expired goods count as short life even where the item has no minimum: a warning, or a refusal where the setting says refuse. A tenant that wants to book them in and send them back keeps the warning.
- **At dispatch, per tenant.** A setting holds the least life left. Short stock is refused. **The item's policy may state its own minimum, which then replaces the tenant's.** Without this, a tenant with a six-month minimum could never ship a product that lives ten days.

**The day life is judged on** is today's date at the branch for a receipt. For goods going out it is the day they are due to leave. No dispatch states a planned day yet, so each step uses the nearest thing it knows:

| Step                     | The day                                                      | What is checked                                                                                |
| ------------------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Receipt                  | The branch's date today, not the date the client sends       | Expiry and the item's receipt minimum                                                          |
| Allocation for a request | The request's needed-by date, or today if that has passed    | Expiry, not the dispatch minimum, because a request serves production                          |
| Creating a dispatch      | The dispatch's business date, which is the day it is created | Expiry and the dispatch minimum. The line is refused here, so the person learns before loading |
| Gate-out                 | The branch's date on that day                                | Both again. This check is the binding one                                                      |

Once the retest checks are switched on (D6), every row except the receipt also checks the retest date on the same day.

A dispatch that waits past a limit is refused at gate-out. It is cancelled and made again with other stock, because a dispatch is never edited (ADR-0030 D9). When a dispatch later gains a planned date, creation uses that date instead, and gate-out stays as it is.

### D5. A new order: `first_expired`

- `first_expired` joins `first_in` in the policy's list of orders. It takes the earliest expiry first.
- Stock with no expiry date sorts after all dated stock. Ties go to the next order in the policy, normally `first_in`, and last to the stock key id. The same input always gives the same answer.
- The candidate gains a nullable expiry date.
- Stock that allocation skips says why: `expired` or `past_retest`.
- **A dispatch offers the same order** where the policy uses `first_expired`. Elsewhere its screen stays as it is. Inventory gives a read that lists stock for an item in the policy's order. It includes whole handling units, each by its earliest expiry. Stock below the dispatch minimum is shown as such and cannot be picked. The person still picks. Picking out of order is allowed and shown, because a dispatch holds no stock (ADR-0030 D4).

### D6. Expired stock is never allocated, issued or dispatched

- **The retest checks start later than the expiry checks.** No command can record a new retest date today, so stock past its retest date could only be scrapped. The retest checks below are switched on in the release that adds the command to record a successful retest (G14). The expiry checks do not wait.
- **Allocation** skips stock past its expiry date or its retest date.
- **Posting refuses it** for issue to production, general issue, ship, and a transfer into a production place, including their whole-unit versions. The refusal is `stock_expired` or `stock_past_retest`, naming the lot and the date. A unit is refused when any lot in its tree is.
- **No override selects it.** ADR-0011 §1 says so, and no permission changes that.
- **Everything that deals with it stays open:** put-away, any other transfer, status change, return to the store or to the supplier, scrap, count and adjustment.
- Reporting what a floor has already consumed also stays open. It is a fact, and the check belongs before it. ADR-0039 checks before it dispenses.
- **The posting judges expiry on the branch's own date today**, never on the business date a client sends. A backdated command cannot pass expired stock.

### D7. The sweep that moves expired stock to hold comes later

D6 makes expired stock unusable without moving it. A scheduled job that also changes its status is a convenience for reports, and is deferred.

## Decisions on open questions

These are the recorded defaults. The owner and the CTO office accept or change them with this ADR.

| #   | Question                                         | Default                                                                                                          |
| --- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Q1  | Where the item states its shelf life             | The tracking policy (D1). The alternative is an item attribute from ADR-0036                                     |
| Q2  | Is stock usable on its expiry date?              | Yes, it is the last day (D2)                                                                                     |
| Q3  | The least life at dispatch, where nothing is set | None. Only expired stock is refused                                                                              |
| Q4  | One tenant minimum for chilled and frozen goods  | The item may state its own (D4)                                                                                  |
| Q5  | Short life at receipt                            | Warn, unless the setting says refuse (D4)                                                                        |
| Q6  | Shelf life per variant                           | Not now. Variants that age differently are different items (D3)                                                  |
| Q7  | A wrong expiry date on a lot                     | Not solved here. A lot's dates are never updated, so the stock is adjusted out and received under a new lot code |

## Consequences

- **Tables: none is new.** `tracking_policy` gains nullable columns for shelf life, the receipt minimum and the dispatch minimum. `lot` already has its expiry column and gains one nullable column for where the date came from. No row is rewritten. It waits its turn in inventory's migration order.
- **Allocation policy schema:** `first_expired` joins the order list. The candidate gains its expiry date.
- **Settings:** the tenant's dispatch minimum, and warn or refuse at receipt.
- **Contracts:** the tracking-policy command and read gain optional fields. A goods-receipt line gains optional manufacture and expiry dates. That line and inventory's own receipt line gain a confirmation field, and both answers gain a short-life warning. New refusals, with catalogue messages on web and mobile: `stock_expired`, `stock_past_retest` (with G14), `receipt_life_too_short`, `dispatch_life_too_short`. Allocation gains two skip reasons.
- **Purchasing:** the goods receipt saves the lot's dates and attributes and passes the lot to inventory. Without this no lot-tracked item can arrive on a purchase order, in any industry. It is a fault of today's code and can be fixed before this ADR is decided.
- **Field app, receive flow:** the floor scans units into a receipt, so it is the first to see a short-life label. Today the flow sends one command at a time, only while online, and the receipt is confirmed on the web. The task decides where the person confirms a warned line and how that confirmation travels, also once commands wait in an offline queue. It must keep rule 11: once a receipt has posted, a changed payload under the same command id fails with `idempotency_conflict`. A refused receipt stores no receipt of its command, so the same command id may be sent again with the confirmation (clarified 26 Dec 2026).
- **Shipping:** it checks at creation, translates inventory's refusals at gate-out as it does for `insufficient_stock` (ADR-0030 D8), and shows the ordered list.
- **Pack data:** the paints allocation policy becomes version 2 with `first_expired`, then `first_in`. Version 1 ships with `first_in` only (#1388).
- **Apparel:** no policy field is set and its pack keeps `first_in`, so nothing changes for stock without an expiry date. What changes is stock whose lot has an expiry date: it is refused once that date has passed, and allocation skips it when it expires before the request's needed-by date. Before the release, the task counts the lots with an expiry date, and how many are already past it, and says both numbers in its deployment note.
- **Risk:** D4 can refuse a loaded dispatch at the gate. The check at creation makes it rare, not impossible.

### Tested against the industries

| Industry                        | What the decisions give                                                                                                                                                           | What stays open                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Paints                          | D1, D2: 24 months from manufacture. D3: one item, one life. D4: six months left at dispatch. D5: first expired, then first in. D6, D7: expired stock stays where it is, unusable  | Nothing                                                  |
| Pharma                          | D1, D2: expiry from the label. D3: one life per strength. D4: a minimum per product. D5: first expired. D6: expiry now, retest with its command. D7: the sweep matters more here  | Lot hold and recall (G14). Recall follows genealogy      |
| Aqua processing                 | D1, D2: chilled in days, frozen in months. D3: two items; freezing makes a new lot. D4: the item's own minimum, or chilled could never ship. D5, D6, D7: as written               | Cold-chain breaks                                        |
| Food and brewing                | D1, D2: a best-before date is the expiry date. D3: a pasteurised product is its own item. D4: a minimum per product. D5: whole kegs in the order list. D6, D7: as written         | Selling after a best-before date where the law allows it |
| Medical distribution            | D1, D2: the label's date always wins. D3, D5, D6, D7: as written. D4: receipt set to refuse                                                                                       | A customer's own minimum                                 |
| Dark stores and pharmacy chains | D1 to D3: as written. D4: a small minimum in days. D5: whole units and loose stock in one order. D6: no sale of expired stock through a dispatch. D7: useful for clearing shelves | Price cuts near expiry. Counter sales (G18)              |
| E-commerce fulfilment           | D1 to D7 help it as they are                                                                                                                                                      | Stock per channel (G6)                                   |
| Apparel                         | D1 to D5: every field empty, `first_in` kept. D6: only a lot with an expiry date is affected. D7: not needed                                                                      | Nothing                                                  |

### Not in this change

- **G14:** holding a whole lot, the retest command, and the sweep to hold.
- **Markdown:** a price or a discount near expiry.
- **A customer's own minimum life.** It is a requirement on the demand (ADR-0011 §3), and dispatch has no customer record yet.
- Temperature excursions and thawing.
- Other batch-consistency rules, such as one lot per delivery.
- Correcting a lot's dates (Q7).

## Alternatives considered

| Option                                     | Why not                                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Store "days left" on the stock             | It is wrong the next morning. The expiry date never is                                         |
| Work the expiry out each time it is read   | A changed shelf life would change the age of old stock, and no index could sort by it          |
| Block expired stock by changing its status | It depends on a job running on time. Between midnight and the job, expired stock could ship    |
| Shelf life as an item attribute            | Inventory would need ADR-0036 first, and a rule in core would have to know an attribute's code |
| Judge life at allocation only              | A dispatch does not allocate, and stock can expire between the two                             |
| Let a manager override expiry              | ADR-0011 §1 rules it out                                                                       |
