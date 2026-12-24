# Integration framework, first slice: design

| | |
| --- | --- |
| Status | Draft for the tech lead and the CTO office, 21 Dec 2026. The tech lead reviews it and the CTO office approves it before INT-T02 starts. §17 lists the three readings of ADR wording that need a CTO-office note and the decisions this design proposes for the CTO office to confirm |
| Scope | The first slice of `core/integration`: loomtiq sends five stock flows outward to one external system per branch, through one generic file adapter, with an uploaded stock file and a daily stock check. Tiers, glossary, outbox and intake, routing, record shapes, delivery states, ordering, references, errors, connections, mappings, the adapter port, scheduling, reconciliation and security |
| Decision record | [ADR-0012](decisions/0012-integration-framework.md) and its 5 Dec 2026 amendment. **Where this design reads the ADR's wording, §17 says so.** §19 maps every ADR point to a section or a follow-up |
| Related | [Inventory design](inventory-design.md) (§7 events, §8 posting path), [ADR-0008 idempotent commands](decisions/0008-idempotent-commands.md), [ADR-0021 file storage adapters](decisions/0021-file-storage-adapters.md), [ADR-0006 greenfield onboarding](decisions/0006-greenfield-onboarding.md), [purchasing design](purchasing-design.md), [connector screens](screens/README.md) (`CON-Hub`, `CON-Setup`, `CON-Mapping`, `CON-Runs`, `CON-Reconcile`) |

**Product scope.** loomtiq is a manufacturing execution system. Two-way sync with a client's external system is in scope. Posting accounts is not.

Rule N is `AGENTS.md` rule N. Qn are the open questions of issue #484, and CO-Qn are the planning questions in its comments.

## 1. Scope of the first slice

The slice is outward only: loomtiq sends, and the external system never sends back. It has five flows and one generic adapter.

| In this slice | What it means |
| --- | --- |
| Five flows | Goods receipt, transfer, adjustment, issue to production, status change (§5) |
| One generic adapter | A folder drop: one file per delivery under an environment root, in json or csv (§13, §16) |
| One connection per branch | A unique index enforces it (Q7, ADR-0012 §7) |
| Reversals | Follow the original (§5, §9) |
| Reconciliation | An uploaded stock file and a stock check, run by a person and daily on its own (§15) |
| Mappings | Unit decimals only (§12, Q3) |

The follow-ups the slice leaves are listed in §18. Not in the slice:

- **Inward flows** (items, suppliers, units, purchase orders) and the inbox of ADR-0012 §4.
- Adapters for a named external system.
- Summary-level posting. A proposal for the CTO office is held with the issue (Q22); it is not designed here and adds no setting.
- Secrets, a vault and SFTP (Q11).
- The connector tracking screen (Q13).

## 2. Tiers

| Part | Tier | Holds |
| --- | --- | --- |
| `core/integration` | core | The framework: connections, flows, deliveries, attempts, runs, the error queue, unit mappings, the stock check, the adapter port. It names no external system and no industry (rule 8). It imports only `@loomtiq/contracts` and platform packages (rule 6) |
| `integration:<name>` adapter modules | product tier | Talk to one kind of external system and implement the adapter port. The first is `integration:file`. Core never imports an adapter. An adapter imports `@loomtiq/integration` and `@loomtiq/contracts` |
| Host wiring | `products/loomtiq/apps/api` | Builds the ports that read inventory, master data and purchasing, registers the adapters, runs the workers (§14). It is the only place that imports an `integration:*` module |
| The inventory outbox | `core/inventory` | The table `inventory.outbox_event` and its writer. Integration reads it through a host port (§4) |

Inventory never imports integration (rule 6). Integration never reads another module's tables (rule 2). Everything it needs from inventory, master data and purchasing arrives through a port declared in `core/integration` and wired in `products/loomtiq/apps/api/src/modules/ports.ts`.

## 3. Glossary

The contracts INT-T01 to INT-T04 use these words and no others for these concepts. In the code and contracts, "external system" stands where ADR-0012 says "ERP".

| Term | Meaning |
| --- | --- |
| Connection | The setup of one branch's link to one external system: its adapter, settings, concurrency budget, sandbox switch and state (active or paused). One per branch |
| Flow | One kind of document sent on a connection (goods receipt, transfer, adjustment, issue to production, status change). A flow is switched on or off per connection |
| Outbox event | A row of `inventory.outbox_event`, written in the posting transaction: `stock_moved` or `status_changed`. Inventory owns it |
| Intake | The step that reads new outbox events through a port and makes a delivery for each event a switched-on flow takes |
| Delivery | The record that one outbox event must reach one external system on one flow. It has a status and its own retry state (data tries, transient failures, time of the next try). It is unique per connection, flow and source event |
| Attempt | One call of the adapter for one delivery, with the payload as sent and the result. A delivery has many |
| Run | One pass of a worker over a connection: a pass of the intake and sending worker, or a stock check. It counts what it read, sent, failed and could not route |
| Ordering key | The id that puts deliveries in order: `reversalOf ?? movementId`. Deliveries with one key go one at a time, oldest first |
| Reference | The id loomtiq writes into the external system's reference field: the delivery's command id. Look-up by reference comes before any retry |
| External reference | What the external system answered: its document number, year if it has one, its line numbers, and the mapping set version used. Stored on the delivery |
| Error queue | The deliveries that stopped and wait for a person: status `error` or `held` |
| Error class | Why an attempt failed: data, period closed, throttled, system down, or unknown outcome (§10) |
| Unit mapping | One unit code and the decimal places the external system keeps for it. Versioned |
| Mapping set version | One saved version of a connection's whole set of unit mappings. A delivery records the version it used |
| Entry limit | The most decimals a quantity may carry at entry in a connected branch for a unit: the smaller of loomtiq's decimals and the mapped decimals (amendment point 2) |
| Pause | A state of a connection or a flow: intake still makes deliveries and the worker sends none. Not a delete (§11) |
| Sandbox switch | A connection's switch that sends to the adapter's sandbox while on, so nothing reaches the real target (§11) |
| Stock file (snapshot) | The external system's stock by item and location, uploaded by a person on the Reconcile screen through `platform/migration`, with the instant it was taken (`taken_at`). Stored once, never changed (§15) |
| Stock check | The comparison of a connection's latest stock file with loomtiq's current balances summed per item and location. It counts matched, mismatched, in flight, unit differs, only here and only there. A person runs it, and it runs daily on its own (§15) |
| In flight | An item and location whose balance changed after the stock file's `taken_at`, so the difference is not counted as a mismatch (§15) |

## 4. The outbox and intake

**Why the table is inventory's.** ADR-0012 §3 puts the outbox row in the posting transaction, and §1 lists "the outbox" among the things `core/integration` holds. Rule 2 lets only a module's `infra/` write that module's tables, and the posting transaction is inventory's. So **inventory owns `inventory.outbox_event` and integration owns delivery state**. Integration reads the outbox through a port the host wires (CO-Q1, Q1). §17 records this reading.

**Where the outbox stands.** The table is built (#489, migrations `0031` to `0033`), and every posting writes its events in its own transaction (#490, `core/inventory/application/movement-events.ts`). Integration reads them with `readOutboxEvents`. The event shape is in `core/contracts/src/inventory-events.ts`: `inventory.stock_moved.v1` and `inventory.status_changed.v1`, one shape, lines with both ends' whole stock key, no personal data (Q21). `workforce.employment_event` and its worker (`employment-exit-worker.ts`) are the pattern for §14.

**Intake.**

1. The intake and sending worker reads the events of one connection's branch through the port `readOutboxEvents(since, limit)`, oldest first.
2. It starts from the high-water mark of its last pass **minus an overlap window of 10 minutes** (Q8).
3. For each event, routing (§5) says which flows take it. The flow must be switched on, and only events whose `occurredAt` is at or after the switch-on instant are taken (ADR-0012 §9). A movement type in neither routing table (§5) makes no delivery, and the run counts it as not routed.
4. It inserts one delivery per flow with `insert … on conflict do nothing` on the unique key (connection, flow, source event id). Reading an event twice makes one delivery.

**Why an overlap.** The event's `created_at` is the posting stamp, taken when the transaction starts. A slow transaction commits after later transactions have committed. A reader that only moves forward would pass its row and never see it. The window re-reads recent rows, and the unique key makes the re-read harmless.

**The known risk.** A posting transaction that takes longer than the window between its stamp and its commit is missed, and nothing says so. The window is 10 minutes against posting times of milliseconds, and a longer transaction is a fault in itself. The follow-up is a nightly check that every event has a delivery or a reason (§18).

**How long events stay.** Events older than the days kept (90 unless set) are deleted by the host's cleanup (#1337), except those that a connection still has to read and those with a delivery that is not finished. So a replay, and the nightly check above, reach back only that far.

**What intake never does.** It never calls an adapter, the disk or the network. It holds no row lock that blocks posting: it only reads. Inventory's posting never waits for integration.

## 5. The routing table

Intake decides by the event name and the movement type. Types in the second table are not sent in this slice (Q6).

| Flow | Event | Movement type | Source document the record needs |
| --- | --- | --- | --- |
| Goods receipt | `stock_moved` | `receipt` | A goods receipt (§6) |
| Transfer | `stock_moved` | `transfer` | None |
| Adjustment | `stock_moved` | `adjustment` | None. The reason code is required by the type |
| Issue to production | `stock_moved` | `issue_production` | Optional: the job named on the movement |
| Status change | `status_changed` | Any type that wrote the event (`status_change`, or the reversal of one) | None. The reason code is required by the type |

| Not sent | Why |
| --- | --- |
| `put_away`, `return_production`, `issue_general`, `ship`, `scrap`, `production` | Not a flow in this slice. Reconciliation shows their effect as differences, and the Reconcile screen's footnote lists them (Q6). Return from production and scrap are the first follow-ups |
| `opening_balance` | Never sent. Opening stock is cross-checked, not posted (ADR-0012 §9) |
| `pack`, `unpack` | They change only the handling unit, not stock the external system holds |
| A movement type in neither table | Not sent. Intake counts it in the run as not routed, so it is visible, never silently dropped |
| The `stock_moved` event of a `status_change` movement | The same movement is sent once, through its `status_changed` event |

**The reversal rule.**

- A `stock_moved` reversal follows the original's `stock_moved` delivery: it joins the flow the original was delivered on, with the same ordering key.
- A `status_changed` reversal follows the status-change flow.
- A reversal whose original was never queued is never queued. The original was not sent, was posted before the switch-on instant or while its flow was off (§11), was missed by intake (§4) or was never a flow. The two are not sent as a pair (ADR-0012 §3, "not sent").
- A reversal whose original delivery was ignored by a person becomes `skipped` (§7): the external system never had the original. This is a decision for the CTO office (§17, d).

**A receipt needs its goods receipt.** The goods-receipt flow takes a receipt whose source document is a goods receipt. A receipt with another source, or none (stock entered by hand), is a data error on its delivery: "receipt names no goods receipt". It is visible in the error queue, never silently dropped. This is a decision for the CTO office (§17, a).

**Transfers.** In this phase a transfer moves stock between places in one branch. A transfer between branches is not built in inventory (`core/inventory/AGENTS.md`: "a branch transfer, not built yet"). The capability "holds a transfer as a transfer purchase order" (amendment point 4) is part of the adapter port (§13), but no flow uses it until that transfer exists.

## 6. The record shapes

INT-T02 defines one record shape per flow in `core/contracts`, as ADR-0012 §2 says. Every record has the movement's id and command id, the branch, the movement's `businessDate` and `occurredAt`, and `reversalOf`. The delivery's reference and the mapping set version used are not in the record: the dispatcher passes the reference to the adapter with the record, and both are stored on the delivery (glossary). Quantities are `{ value, unit }` with the value as a decimal string of at most six decimals, never a number (rule 3). Where each field comes from:

| Field group | Source | Port |
| --- | --- | --- |
| Movement id, type, branch, `businessDate`, `occurredAt`, `reversalOf`, reason code, source document, movement line ids, movement line numbers, quantity as entered, base quantity, both ends' location, status, owner, lot id | The outbox event | The outbox port (§4) |
| Item code and name, variant code, unit codes (from ids), location codes, lot code | Master data and inventory's read side, looked up by the ids on the event | The master codes port: ids in, codes out. An id with no code is a data error that names the id |
| Goods receipt number, supplier, the order number per line (nullable), the purchase order line id, accepted quantity per line, receipt photos and units | Purchasing's `readGoodsReceipt` | The goods-receipt port (Q5) |

**What stays in loomtiq.** The event's status reason and handling unit are not in the record. No external system in this phase holds them, and packing is not sent (§5).

**The goods-receipt port.** The record needs its order link, and movements do not carry it (Q5). The host wires purchasing's `readGoodsReceipt` (`core/purchasing/application/read-goods-receipt.ts`) as a read-time port, and builds the `PurchasingReadCaller` it needs. The port maps only the fields in the table. It drops the names of people: `readGoodsReceipt` returns `createdBy` and `lastSavedBy`, and a record holds no person (below). It accepts only a confirmed receipt (`status` is `confirmed`), and a confirmed receipt never changes, so a read at send time equals a read at posting time. It carries the order number per line, nullable, because a receipt can span orders. On `develop` today `readGoodsReceipt` is used inside `core/purchasing` only and is not in its `index.ts`. INT-T17 adds `readGoodsReceipt` to purchasing's `index.ts`.

**Names may be newer on a retry.** Codes and names come from lookups at send time, so a retry may carry a newer name. Quantities never change.

**The purchase order line number is not in that read.** The read gives the purchase order line id (`purchaseOrderLineId`) and the order number, not the line's own number. A system that posts against an order line needs the number. Adding it is a contract and purchasing follow-up (§18). The first adapter, the file adapter, writes the id.

**A line is one movement line.** A record carries every line of its event. Issue to production with 500 lines is one record with 500 lines, within the command limit `linesMax` (500). A system that takes whole documents gets one document, and a system that takes lines one by one is a capability (§13).

**No personal data.** The event carries none (INV-T29 decision 3), and the ports add none. A record holds no user id, name or note.

## 7. Delivery statuses

| Status | Meaning |
| --- | --- |
| `queued` | Made by intake. Waits for its turn on its ordering key |
| `sending` | The worker has claimed it and set a lease end (§8). An attempt is running, or its lease ended and the outcome is unknown |
| `waiting` | An attempt failed in a way that retries. A time is set for the next one. A person may also act on it, so a misconfigured target can be cleared |
| `held` | The external system refuses for a reason outside loomtiq's control, such as a closed period, or the outcome of a send is unknown and the adapter cannot look up (§9). It waits for a person to release or settle it |
| `error` | Stopped after 3 data tries (§10). In the error queue |
| `delivered` | The external reference is stored |
| `ignored` | A person decided it is not to be sent |
| `marked_posted` | A person says it was posted outside loomtiq, and gives the document number |
| `skipped` | A reversal whose original was `ignored` (§5). Set by the system, never sent |

| From | To | Who or what |
| --- | --- | --- |
| `queued` | `sending` | The worker's claim, when every earlier delivery of the key is final (§8) |
| `waiting` | `sending` | The worker's claim, when the time has come and every earlier delivery of the key is final |
| `sending` | `delivered` | The adapter answered with a reference |
| `sending` | `waiting` | A retryable failure (§10) |
| `sending` | `error` | The third data failure |
| `sending` | `held` | Period closed. Or an unknown outcome on an adapter that cannot look up |
| `sending` (lease ended) | `delivered`, `waiting` or `held` | The worker treats it as an unknown outcome and looks up by reference first (§9): found, `delivered`. Not found, `waiting`. An adapter that cannot look up, `held` |
| `error`, `held`, `waiting` | `queued` | **A person**: retry (retry now for `waiting`). It sets the data tries to 0 |
| `error`, `held`, `waiting` | `ignored` | **A person**: ignore, with a reason |
| `error`, `held`, `waiting` | `marked_posted` | **A person**: mark posted, with the document number |
| `queued` | `skipped` | The system, for a reversal whose original is `ignored` or `skipped` |

Rules:

- A person's action is a command with a `commandId` and an audit row. They are the only transitions a person makes (ADR-0012 §6: fix and retry, ignore, or mark posted).
- Retry, ignore and mark posted need the permission of the Runs screen. Mark posted stores the document number as the external reference. A person may act on `waiting` as well as `error` and `held`, so a delivery sent to a misconfigured target does not have to run through its waits.
- `delivered`, `ignored`, `marked_posted` and `skipped` are final. No delivery goes back from them (rule 7).
- Pausing a flow or a connection changes no status. Deliveries stay `queued` and the worker does not take them (§11).

## 8. Ordering

**Per ordering key only** (ADR-0012 §3, Q9).

- Deliveries with the same key go one at a time, oldest first. A delivery is taken only when every earlier delivery of its key is final (`delivered`, `ignored`, `marked_posted` or `skipped`).
- A key with a delivery in `error`, `held` or `waiting` holds back the deliveries after it, so a reversal never overtakes the document it reverses. Other keys carry on.
- Different keys go in parallel, within the connection's concurrency budget. The budget is a setting on the connection. The default is 1, so a first connection is easy to follow. A higher number is a setting change. This technical default is added by this design (§18).

**The claim.** The worker claims in one transaction and calls the adapter outside any transaction.

1. In the first transaction it picks only the head delivery of each ordering key: the oldest delivery of the key that is not final. It skips the key when its head is locked or not due (`waiting` with a time still to come, `error`, `held`, or `sending` with a lease still running), so `FOR UPDATE SKIP LOCKED` can never let a later delivery of the same key through. It sets `sending` and a lease end, and commits. The lease lasts the adapter timeout plus 30 seconds (a technical default, §18).
2. It calls the adapter, outside any transaction (§13).
3. In a second transaction it records the attempt and the new status.

A delivery whose lease ended while it was `sending` (the worker stopped between the two transactions) is an unknown outcome: the next pass looks up by reference first (§9). An adapter that cannot look up sends it to `held`.

**Order between documents is a follow-up.** The mockup says "an issue waits for its goods receipt". That is an order between two documents with different keys, and this slice does not build it (Q9, §18). A system that refuses an issue before its receipt gets a data error, which a person retries.

## 9. Reference, look-up by reference, and reversal

**Reference** (ADR-0012 §3). The delivery's command id is the reference. The adapter writes it into the field the external system offers for it. For the file adapter it is a column of the file and part of the file name.

**Before any retry the adapter looks the record up by that reference.** If it is there, the adapter returns the stored answer and the delivery becomes `delivered` with that external reference. A timeout, or a lease that ended while sending (§8), is an unknown outcome and looks up first (§10). A capability says whether the adapter can look up. One that cannot is not allowed to retry after an unknown outcome: the delivery goes to `held` for a person.

**Where the external reference is stored (Q2).** ADR-0012's Consequences say movement lines gain it. `movement_line` is append-only (rule 7), and an answer that arrives later cannot be written to it. **The external reference is stored on the delivery**, linked to the movement id and its line ids. Reversal and reconciliation read it there. §17 records this reading.

**Reversal.** The record of a reversal names the original's external reference, read from the original's delivery. The adapter calls the external system's reverse or cancel with it. There is never a delete. If the original has no delivery, there is no reversal delivery either (§5).

**Whole document or per line.** The adapter declares which it supports (§13). On a per-line system, a partial success is recorded per line on the delivery's external reference. The retry sends only the lines without a reference.

**Posted or delivered (Q12).** The screens show "Delivered" when the external reference has no document number from the external system, and "Posted" when it has one. The file adapter returns none, so it shows "Delivered".

## 10. Error classes and the retry plan

| Class | Examples | Rule |
| --- | --- | --- |
| Data | Unit not mapped, too many decimals, an id with no code, the system rejected the document | Counts a data try. At most **3 data tries**, then `error` with the reason. A person retries, ignores or marks posted |
| Period closed | The system's posting period is not open | `held`. "Repost in the open period" is a follow-up |
| Throttled | A limit or a Retry-After answer | A transient failure. Wait as the external system said |
| System down | Timeout, server error, unreachable folder | A transient failure. Back off with jitter. Alerts are a follow-up (Q19) |
| Unknown outcome | A timeout after the send, or a lease that ended while sending (§8) | A transient failure. Look up by reference first (§9), then decide. An adapter that cannot look up sends it to `held` |

**The retry plan (defaults).** At most 3 data tries (fixed, Q17). A list of waits of **5, 15 and 60 minutes**, each with jitter of **plus or minus 20%**. The waits are editable on the connection (Q17). The 3 tries and the use of the list below are decision (b) in §17.

**Two counters on the delivery.**

- **Data tries**: data failures so far, at most 3. A person's retry sets it to 0.
- **Consecutive transient failures**: system down, throttled and unknown outcome in a row. An attempt that gets an answer from the system sets it to 0.

**The waits.**

- After a data failure the wait is the list value at the data-try number: 5 minutes, then 15. The third data failure stops the delivery (`error`).
- After a transient failure the wait is the list value at the transient count, then it stays at the last value (60 minutes) until it works.
- A throttled answer waits as the external system said. The list is used only when no wait is given.
- Jitter spreads the retries of many deliveries that failed together. It applies to the list values, not to a wait the external system gave.

**Who classifies.** The adapter returns a class with each failure. Core never reads an adapter's message to decide. A failure with no class is a data error, so it ends in front of a person, not in a loop.

**Error wording.** An error keeps the reason in plain words that name the document, the line, the value and the limit (R16).

## 11. Connections and flows

**One connection per branch** (Q7, ADR-0012 §7). A unique index on (tenant, branch) enforces it. The entry limit then has one answer per branch and unit.

**A connection holds:** the branch, the adapter key, the adapter's settings (§13), the adapter timeout (§13), the concurrency budget (§8), the wait list (§10), the mapping set version in force, the sandbox switch, the switch-on instant of each flow, and its state.

**Pause.** A connection or a flow can be paused. Pause is a state, not a delete. While paused, intake still makes deliveries (nothing is lost) and the worker does not send them. Deliveries wait as `queued` and go in order when it resumes. Pause is a command with a `commandId` and an audit row.

**Switch-on.** A flow is switched on by a person, one flow at a time (ADR-0012 §9). Switching on stores the instant. **Only events whose `occurredAt` is at or after the switch-on instant are sent.** Earlier stock reaches the external system through the opening stock and the cutover cross-check (ADR-0006, §15), never by replaying history. Switching a flow off stops intake for it. Switching it on again stores a new instant. **The switch-off gap:** an event posted while its flow is off, including a reversal of an original that was delivered, is never sent and shows only in reconciliation (§17, c). Replay by filter is a follow-up.

**Sandbox** (ADR-0012 §7). A connection has a sandbox switch. While it is on, the adapter sends to its sandbox (for the file adapter, the `sandbox` subfolder, §16) and nothing reaches the real target. The attempt records that it went to the sandbox, and the delivery ends `delivered` with its external reference marked as a sandbox send; turning the switch off never sends it again, and only later events reach the real target (§17, e). The sandbox is for trying a connection before its flows go live (ADR-0012 §9). Switching it on or off is a command with a `commandId` and an audit row.

**Entry limit (Q4).** While a connection is active, the entry limit of its branch applies (§12). Purchasing (#1292) and inventory with dispatches (#1293) read it where a quantity is entered. The dispatcher still refuses over-precise or unmapped quantities as data errors and never rounds: a balance that was finer before the branch was connected may leave whole. **Map a branch's units before connecting it:** a connected branch refuses every unit without a mapping.

## 12. Mappings

**Unit decimals only in this phase** (Q3, amendment point 1). A unit mapping holds the unit code and the decimals the external system keeps. The file adapter writes loomtiq's codes, and the stock file uses loomtiq's codes, so no code translation is needed yet. Mappings for items, locations (with aggregation and "never sent" moves), statuses, movement types and factors come with the first named adapter (§18).

**Versioning.** The set of a connection's unit mappings is saved as a whole. Each save is a new **mapping set version** with the saver as its owner (Q14). A delivery records the version it used. A version in use is never changed (rule 7). Date-effective mappings are not needed until factors exist.

**The entry-limit port.** `core/integration` serves `entryDecimalsLimit(branch, unit)`. It has three answers:

1. **No connection** on the branch: "no limit from integration". The caller uses loomtiq's unit decimals alone.
2. **A limit of n decimals**: the smaller of loomtiq's decimals for the unit and the mapped decimals.
3. **Unmapped** (a connected branch, the unit has no mapping): the caller refuses, naming the unit. If the limit cannot be read the caller also refuses (rule 10). There is no default precision.

**The outward data error.** Before sending, the dispatcher checks every line. A quantity with more decimals than the mapping allows, or in an unmapped unit, is a **data error** that names the document, the line, the quantity and the allowed decimals (amendment point 1). The quantity is never rounded, and a trailing zero does not count as a decimal if purchasing's existing check does not count it (to confirm in INT-T08, which reads that check). No line of the document is sent when one is refused.

**Transfer lots.** When an adapter declares that its system holds a transfer as a transfer purchase order, the transfer record's lots must add up exactly to the line quantity, and a difference is a data error before anything is sent (amendment point 4). This is dormant until a transfer between branches exists (§5).

## 13. The adapter port

The port is declared in `core/integration`. An adapter module implements it.

| Member | What it does |
| --- | --- |
| `key`, `capabilities` | The adapter's key and its capability list (below) |
| `settingsForm` | The fields a person fills in on the connection (below) |
| `validateSettings(settings)` | Checks the settings with no side effect |
| `testConnection(settings)` | Checks the folder or address, writes nothing real. The result is shown on the page and not stored (Q18) |
| `send(record, reference)` | Delivers one record, to the sandbox while the connection's sandbox switch is on (§11). Returns an external reference, or a failure with an error class |
| `lookUp(reference)` | Finds a delivery by its reference. Returns the external reference or nothing |
| `reverse(record, externalReference)` | Calls the system's own reverse or cancel |

**Capability list** (ADR-0012 §7, amendment point 4; the names INT-T16 uses). Each is a flag the framework reads, never a name of a system:

- `whole_document` or `per_line`: how a record is accepted (§9).
- `look_up`: can look up by reference (`lookUp`).
- `document_number`: the system answers with a document number (Q12).
- `reverses`: can reverse by external reference.
- `transfer_as_order`: holds a transfer as a transfer purchase order.
- `flows`: the flows it takes.
- `dry_run`: can validate and map without posting. Dry-run mode for a live flow is a follow-up.

The file adapter declares `whole_document`, `look_up` true, `document_number` false, `reverses` true, `transfer_as_order` false, and all five flows.

**Settings form fields.** A field has a key, a label key (text through the catalogue), a type, a flag for required and a hint. The file adapter has two fields: `folder`, 1 to 4 segments of `[a-z0-9][a-z0-9_-]{0,39}` joined by `/`, and `format`, `json` or `csv`. The folder is relative, never absolute and never containing `..` (§16). A file is named `<flow>-<reference>.<ext>`. The write is atomic (written under a temporary name, then renamed). Look-up is a check for the file, so a repeat send never makes a second file.

**Timeouts.** Every adapter call has a time limit set by the framework, default 60 seconds. A call that exceeds it is an unknown outcome (§10). The limit is a connection setting. A call never runs inside a database transaction. The worker claims a delivery, commits, calls the adapter, then records the attempt in a second transaction (§8).

**The scripted test adapter.** Core tests use a scripted adapter that returns what the test tells it. Only the file adapter runs against a real folder. Named adapters will need recorded or sandbox systems (§18).

## 14. Scheduling

**Host workers.** The api host runs the workers as the exit worker does (`employment-exit-worker.ts`): a plain interval that never overlaps with the pass before it, stops on shutdown and waits for the pass in progress. `platform/jobs` is not wired into the API, and this is a poll over a table, so a timer and row locks fit.

- The **intake and sending worker** runs often (default every 15 seconds, a technical default, §18). Each pass does the intake, then sends deliveries that are due.
- A **stock check worker** runs hourly and starts a check for each connection that has a stock file and whose last check is 24 hours old (Q16, §15).
- Two instances never take the same delivery: the claim (§8) uses `FOR UPDATE SKIP LOCKED` on the head delivery of each key, as the exit consumer does for its rows.

**System purposes.** A worker's writes use a system caller from the host (`systemWriteCaller`), never a request. Each worker has its own purpose with a fixed id and only internal permission keys (`system-caller.ts`: `systemPurpose` refuses a key a person can hold). The internal permission keys are `integration.delivery.send` and `integration.stock-check.run` (the latter as INT-T15 names it). The audit shows "system: integration sending" and "system: integration check".

**System writes.** Each write by a worker is a command. Its `commandId` is derived deterministically with `deriveCommandId` (`platform/write/src/derive-command-id.ts`) from the delivery id and the step, so a repeated pass is idempotent. Instants come from the write stamp. A business date comes from the event. One is never derived from the other (rule 4).

**How tenants are found.** No table lists tenants across the board (rule 1). The host uses its cached tenant list (`productTenants` and `cachedTenantList`: organisations from the identity service with at least one user, refreshed every 5 minutes). A worker takes one tenant at a time and runs inside that tenant's scope. A failure in one tenant does not stop the others.

**One run at a time per connection.** A run is recorded with its start, end, counts and result. A new run for a connection does not start while one is open.

## 15. Reconciliation

**The stock file.** It is the external system's stock by item and location. A finance or warehouse manager uploads it on the Reconcile screen through `platform/migration` (the file is read into a `RawTable`), previews the problems, and imports it with `importStockSnapshotCommand`, which refuses with `stock_snapshot_invalid` while the preview has problems. Each file has the instant it was taken, `taken_at`. It is stored once and never changed (rule 7): `stock_snapshot` (connection, `taken_at`, file name, row count, who imported it and when) and `stock_snapshot_line` (row number, item code, location code, a quantity `>= 0` as a decimal string, unit), unique per snapshot, item code and location code. Both are append-only and isolated by tenant and branch (INT-T09). The adapter writes no stock file. The file uses loomtiq's item, location and unit codes (Q3).

**The check.** A person runs `runStockCheckCommand` (key `integration.reconciliation.save`). The daily check is `scheduledStockCheckCommand` (internal key `integration.stock-check.run`). Both call one function. It uses the **latest stock file of the connection**, and refuses with `stock_snapshot_missing` when there is none. It compares that file with loomtiq's **current balances summed per item and location** (over variant, status and lot), and records one `stock_check` with these counts:

| Count | When |
| --- | --- |
| Matched | The quantities are equal |
| Mismatched | They differ, and no balance of the key changed after `taken_at` |
| In flight | They differ, and a balance of the key changed after `taken_at` |
| Unit differs | The file's unit is not the item's base unit, the unit of loomtiq's balances (`qty_base`). Nothing is compared and nothing is converted: factors are a follow-up (§18) |
| Only here | loomtiq holds stock for the item and location, and the file has no row for it |
| Only there | The file has a row, and loomtiq holds no balance for it |

**The daily check.** Once every 24 hours per connection with a stock file, started by the hourly worker, with no time-zone setting (Q16). A fixed local hour per branch is a follow-up. It reuses the latest file, so a person uploads a fresh file for a check that means something.

**The in-flight rule** (Q10). Reconciliation has no as-of read of balances. The rule depends on `balance.updated_at`, which the posting statements set (`increaseBalances` and `changeBalances` in `core/inventory/infra/posting.sql-escape.ts`). **The limit:** a key that changes after every stock file is never compared, because it is always in flight. An as-of read is the follow-up (M4-T12, blocked).

**What shows up as a difference.** The movement types not sent (§5) change balances the external system does not hear about. They appear as differences, and the screen footnote names the types (Q6). Opening stock is cross-checked at cutover by uploading the external system's opening stock and running the check. Listing every balance with more decimals than the mapped unit takes (amendment point 5) is not part of this check: it is a follow-up (§18).

**Not in the slice.** The comparison of order, shipment and receipt counts (ADR-0012 §8's first bullet) needs the inward flows. Repair actions on a mismatch (retry, repost, adjust) are retry from the error queue only. Repost and adjust are follow-ups (§18).

## 16. Security

- **Folder paths sit under an environment root.** The root is `INTEGRATION_FILE_ROOT`, set by the deployment, as `FILE_STORAGE_PATH` is for local storage (ADR-0021, Q11). A connection stores a relative folder name. The adapter joins them as `<root>/<tenantId>/<folder>`, and `<root>/<tenantId>/<folder>/sandbox` while the sandbox switch is on (§11). It resolves the result and refuses one outside the root, one with `..`, and a link that leaves it. Keys keep the tenant prefix, as ADR-0021 point 6. A client's folder can be a mounted share.
- **No secrets in this phase** (Q11). The file adapter holds none. SFTP and a vault come after a vault decision and an approved dependency. No setting field is secret, and nothing secret is stored or logged.
- **Payloads are kept on attempts** as sent, with no clean-up job in this phase (Q20). A retention setting and job is a follow-up. The records carry no personal data (§6).
- **Every write is a command with a `commandId` and an audit row** (rules 2 and 11). A refusal is an `IntegrationRefusal` with the error objects in `@loomtiq/contracts`. It reaches the screen as 422 through the module's `WriteErrorFilter`.
- **Rows are isolated by the database.** Every table has `tenant_id`, forced row-level security and the standard columns (rule 1). The tables are scoped by branch where the data belongs to a branch.
- **Messages.** Every new refusal code has a message in the translation catalogue, so a person reads words, not a code (engineering standards, errors; R16).
- **Words.** `core/integration` and `core/contracts` hold no industry word and no system name (rule 8).

## 17. Readings of ADR wording that need a CTO-office note

| # | The ADR says | This design reads it as | Status |
| --- | --- | --- | --- |
| 1 | §1: `core/integration` holds "the outbox and inbox". §3: a posted movement "writes an outbox row in the same transaction" | **Inventory owns `inventory.outbox_event`. Integration owns delivery state** and reads the outbox through a host port. Rule 2 forbids integration writing inventory's tables (CO-Q1, Q1) | **Needs CTO-office note** (outbox ownership). Default as stated |
| 2 | Consequences: "movement lines gain the stored ERP reference" | **The external reference is stored on `integration.delivery`**, linked to the movement id, because `movement_line` is append-only (rule 7) (Q2) | **Needs CTO-office note** (where the external reference is stored). Default as stated |
| 3 | §5: mappings cover units, items, suppliers, locations, statuses, lots and movement types. The amendment requires the unit mapping to hold decimals | **This phase builds the unit code and decimals mapping only.** The file adapter and the stock file use loomtiq's codes. The rest come with the first named adapter (Q3) | **Needs CTO-office note** (the mapping subset). Default as stated |

**Decisions this design proposes for the CTO office to confirm.** Each has a default and a consequence. They are not readings of the ADR.

| # | Decision | Default | Consequence |
| --- | --- | --- | --- |
| a | A receipt with no goods receipt (§5) | A visible data error in the error queue: "receipt names no goods receipt" | Stock entered by hand as a receipt waits in the error queue until a person ignores it. The alternative: not sent, shown only by reconciliation |
| b | The retry reading (§10) | At most 3 data tries, waits of 5 then 15. The 60-minute wait is used by transient failures, which stay at 60 until they work | A data error never waits 60 minutes. A system that stays down is retried every hour with no limit and no alert (Q19) |
| c | The switch-off gap (§11) | An event posted while its flow is off, including a reversal of an original that was delivered, is never sent and shows only in reconciliation | A reversal can leave the external system holding a document loomtiq has reversed, until a person repairs it there |
| d | A reversal of an ignored delivery (§5) | It is `skipped` | A person who ignores an original that the external system in fact has leaves the reversal unsent. They mark it posted instead |
| e | A delivery sent while the sandbox switch is on (§11) | It ends `delivered`, marked as a sandbox send, and is never sent again when the switch is turned off | Documents posted while a connection is in the sandbox never reach the real target; the sandbox is used before flows go live |
| f | Amendment point 5, the cutover list of balances with more decimals than the mapped unit takes (§15) | A follow-up: the stock check of this slice has the six counts of INT-T09 and INT-T15 and no decimals list | Until the follow-up, over-precise opening balances show only when a delivery carrying them is refused as a data error (§12) |

One further point needs the tech lead, not a note on the ADR:

- INT-T01 is the INV-T29 event contract draft and needs CTO-office approval as drafted (Q21).

## 18. Follow-ups

Listed, not planned.

- **Inward flows** (items, suppliers, units, purchase orders and changes) with the inbox.
- **Named-adapter mappings:** items, locations with aggregation, statuses, movement types, factors, and date-effective mappings (with the factors).
- **SFTP** and a **secrets vault**.
- **The entry limit on inventory and shipping screens:** their reads do not give it yet, so a screen learns it from the server's refusal (amendment point 2).
- **The purchase order line number** in the goods-receipt read (Q5).
- **More flows:** the gate-in note, the inspection result, return to supplier, and the other movement types (Q6).
- **More behaviour:** order between documents (Q9); alerts (Q19); replay by filter, as far back as outbox events are kept (§4); assigning the error-queue owner (Q14); dry-run mode for live flows; payload retention (Q20); repost into an open period; a nightly check that every event has a delivery or a reason (Q8).
- **Reconciliation:** an as-of read of balances (M4-T12); repair actions repost and adjust (ADR-0012 §8); listing balances with more decimals than the unit takes (amendment point 5).
- **Connection setup:** the rate budget (ADR-0012 §7); the capability items release or edition, warehouse add-on, and API versus browser, each with its named adapter.
- **Testing:** core uses a scripted adapter and only the file adapter runs against a real folder. Named adapters will need recorded or sandbox systems.
- **Screens and seed data:** `CON-Tracking` (Q13), demo seed data, a DEMO-CHECK walk.
- **Rules:** a lint rule so only the api host imports `integration:*` modules and adapters never import each other (Q15).
- **Summary-level posting** (Q22): the proposal is with the issue and its draft ADR amendment goes to the CTO office. It is built only after per-document sending runs against a real system and volume shows a need. This slice's delivery key and statuses stay valid for it.

**Technical defaults this design adds** (not in the issue's question list; the tech lead may change them). The decisions with a business consequence are in §17.

- The concurrency default is 1 (§8).
- The claim lease is the adapter timeout plus 30 seconds (§8).
- The intake and sending worker polls every 15 seconds (§14).
- The adapter timeout is 60 seconds (§13).
- The master codes port also gives lot codes (§6).
- Each system write has a deterministic command id (§14).

## 19. Where each ADR-0012 point is covered

| ADR-0012 point | Designed in | Or follow-up |
| --- | --- | --- |
| §1 Tiers | §2 | |
| §2 One record shape per document | §6 | Shapes for flows outside the slice: §18 |
| §3 Same transaction | §4 (inventory writes, integration reads) | Reading in §17 row 1 |
| §3 Ordering key | §3, §8 | Order between documents: §18 (Q9) |
| §3 Idempotency at the system, look-up first | §9, §10 | |
| §3 The external reference is stored | §9 | Stored on the delivery: §17 row 2 |
| §3 Reversal, "not sent" | §5, §9 | |
| §3 Whole document or per line | §9, §13 | |
| §4 Inbox: change detection, stale updates, missing mappings | Not in this phase | Inward flows: §18 |
| §5 Mappings: units with factor and rounding | §12 (decimals only, never rounded) | Factors, date-effective mappings: §18 |
| §5 Mappings: items, suppliers, locations, statuses, lots, movement types, "batches first" | Not in this phase (§17 row 3) | Named-adapter mappings: §18 |
| §5 Mapping owner, and the error-queue owner | §12 (the saver of the version, Q14) | Assigning owners: §18 |
| §6 Errors, the five classes | §10 | Alert after a set time: §18 (Q19); repost in the open period: §18 |
| §7 Credentials in a vault | §16 (none in this phase) | Vault: §18 |
| §7 Concurrency budget, capability list, pause per flow | §8, §11, §13 | Replay by filter: §18 |
| §7 Sandbox | §11, §16 | |
| §7 Dry-run mode | Capability only (§13) | Dry-run for live flows: §18 |
| §7 Rate budget | Not in this phase | §18 |
| §7 Capability items: release or edition, warehouse add-on, API versus browser | Not in this phase | Named adapters: §18 |
| §7 One connection per branch | §11 | |
| §8 Nightly reconciliation: stock against a snapshot | §15 (an uploaded stock file) | As-of read: §18 |
| §8 Repair actions: retry, repost, adjust | Retry: §7 | Repost and adjust: §18 |
| §8 Nightly reconciliation: documents (order, shipment, receipt) | Not in this phase | Inward flows: §18 |
| §8 Audit of every payload, retention | §16 | Retention: §18 (Q20) |
| §9 Cutover: opening stock cross-check | §11, §15 | |
| §9 Flows switched on one at a time | §11 | |
| Systems without an API | Not in this phase | Named-adapter work: §18 |
| Consequences: design doc before the first connector task | This document | |
| Consequences: stored reference on the line, source document link on events | §9 (reference), §6 (order link, Q5) | Purchase order line number: §18 |
| Consequences: each adapter tested against a recorded or sandbox system, capability list tested | §13 (scripted test adapter, real folder for the file adapter) | Named adapters need recorded or sandbox systems: §18 |
| Amendment 1: decimals per unit, never rounded, data error | §12 | |
| Amendment 2: the entry limit, three answers, port | §12 | On inventory and shipping reads: §18 |
| Amendment 3: inward over-precise quantities | Not in this phase | Inward flows: §18 |
| Amendment 4: transfers held as purchase orders | §5, §12, §13 (capability, dormant) | A transfer between branches: §5 |
| Amendment 5: cutover lists over-precise balances | Not in this phase (§15) | Listing over-precise balances: §18 |
| Amendment consequences: the port and the capability defined before the first connector task | §12, §13 | |
| Amendment consequences: every new refusal has a catalogue message | §16 (Messages) | |
