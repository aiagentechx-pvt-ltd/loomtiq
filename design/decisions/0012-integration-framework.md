# ADR-0012: Integration framework: one ERP-neutral connector core, one adapter per ERP

|           |                                                                                                                                                                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | Accepted by the owner (D19) and the CTO office (D12), 25 Nov 2026; amended 5 Dec 2026 (an ERP's decimals per unit; transfers held as purchase orders); amended 21 Dec 2026 (three channels, the interface table, lookup and acknowledgements)                                                                                                              |
| Builds on | [ADR-0002](0002-tiers-platform-core-editions.md) (tiers), [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0011](0011-inventory-allocation-and-stock-segregation.md), the [gap review §4](../inventory-gap-review.md#4-erp-integration-what-the-connector-design-must-add-d19), and the connector screens in the approved screen design |

## Context

loomtiq keeps its own inventory ledger and must sync two ways with each client's ERP:

- **Inward:** items, variants, suppliers, units, purchase orders and their changes, bills of materials, costs.
- **Outward:** gate-in notes, goods receipts, quality results and stock-status changes, transfers, adjustments, issues to production, production receipts, deliveries.

The first client runs different ERPs at different units, and later clients bring other ERPs or their own systems. The approved screen design shows "one connector for any ERP". The same rule fits loomtiq: adding an ERP adds a column to the mappings, not new screens.

Real ERPs make this hard:

- most have no idempotency key, and a timeout can post twice;
- they reverse documents instead of deleting them;
- they reject postings to closed periods, and they throttle;
- they model variants, batches, stock types and bin-level detail differently;
- they change field names between versions.

## Decision

### 1. Tiers

| Part                                                                            | Tier                                     | Holds                                                                                                                                                                 |
| ------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/integration`                                                              | core                                     | The ERP-neutral framework: connections, flows, the outbox and inbox, runs, the error queue, mappings, reconciliation, the adapter port. No ERP name anywhere (rule 8) |
| One adapter module per ERP (and generic REST, SOAP, file and database adapters) | product tier, tagged `integration:<erp>` | Talks to one ERP. Implements the adapter port. The ERP's name appears only here and in its labels (D9)                                                                |
| `platform/`                                                                     | platform                                 | Secrets vault access, HTTP client, scheduler, audit: technical building blocks only                                                                                   |

### 2. One record shape per document

- Each document that crosses the boundary has one loomtiq shape, owned by `core/contracts`: purchase order, goods receipt, issue, transfer, adjustment, status change, and so on.
- Adapters map that shape to and from their ERP.
- Modules never see ERP fields.

### 3. Outward: the outbox

- **Same transaction.** A posted movement writes an outbox row in the same transaction (the outbox pattern, as in inventory-design §7).
- **Ordering key.** Each row has one: the document's root id, so a reversal waits for its original and a change waits for its create. Rows with the same key are sent one at a time, in order; different keys go in parallel, within the connection's concurrency budget (§7).
- **Idempotency at the ERP.**
  - The adapter writes loomtiq's command id into the ERP's reference field (a header text, external id or journal reference field, whichever the ERP offers).
  - **Before any retry, it looks the record up by that reference.** If it's already there, it records the ERP's document and doesn't post again.
  - A timeout is "outcome unknown" and always looks up first.
- **The ERP's reference is stored on loomtiq's line:** system, document number, year (where the ERP has one), line and the mapping version used. Reversal and reconciliation need it.
- **Reversal.** A loomtiq reversal makes the adapter call the ERP's own reverse or cancel with the stored reference. There is never a delete. If the original never reached the ERP, both are marked "not sent" and neither is posted.
- **Whole document or per line.** Each adapter declares which it supports. On a per-line ERP, a partial success is recorded per line.

### 4. Inward: the inbox

- **Change detection, per flow:** the ERP's change events where it has them; otherwise polling with a cursor and an overlap window, and a full re-sync action.
- **Stale updates.** Each inbound record carries the source's version or timestamp. An older update than the one already applied is dropped and logged.
- **Missing mappings.** A record that can't be mapped waits in the inbox with the reason ("unit CONE(2000MTR) not mapped"). The rest of the run carries on.

### 5. Mappings

- Versioned, and date-effective, like decision tables. Each one has an owner: a person, shown on screen.
- **They cover:**
  - units, with factor and rounding per ERP and field-length limits;
  - items and variants: loomtiq's item and variant axes to the ERP's SKU or product dimensions;
  - suppliers;
  - locations, with an **aggregation rule** that collapses bins and handling units into the ERP's storage location, and the list of loomtiq moves never sent (a bin-to-bin move inside one storage location);
  - statuses and reason codes;
  - lot and batch classes, with attribute-to-characteristic mapping;
  - movement types: one loomtiq movement can map to different ERP movement types depending on its from and to (a status change from quality hold to available is a different ERP movement from blocked to available).
- **Batches first.** A batch or lot that the ERP needs is created there, with its attributes as characteristics, before anything posts against it.

### 6. Errors

| Class                      | Examples                                               | Rule                                                                                                 |
| -------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Data                       | Mapping missing, validation, ERP rejected the document | Stop after 3 tries; to the error queue with an owner; fix and retry, ignore, or mark posted manually |
| Period closed              | The ERP's posting period isn't open                    | Hold; offer "repost in the open period" with a new posting date, approved                            |
| Throttled                  | HTTP 429, concurrency limit                            | Back off, honour Retry-After; never counted as a failure                                             |
| ERP down or sign-in failed | Timeout, 5xx, expired credentials                      | Back off with jitter; alert after the configured time; never counted as a data failure               |
| Unknown outcome            | Timeout after send                                     | Look up by reference first (§3)                                                                      |

### 7. Connections

- **Credentials:** in the vault, rotated on a schedule, with alerts before a provider's own expiry (identity-provider secrets, API tokens).
- **Per connection:**
  - a concurrency and rate budget;
  - a capability list for the adapter and the ERP version: the ERP's release and edition; whether its warehouse-management add-on is present; whether it has an API or only browser automation;
  - a sandbox flag and a dry-run mode that validates and maps without posting;
  - pause per flow;
  - replay by filter after a mapping fix.
- **Unit and plant:** one connection per branch, company or unit, so each unit can run its own ERP.

### 8. Reconciliation and audit

- **Nightly reconciliation** per connection:
  - purchase order, shipment, receipt and ERP receipt;
  - stock by item, location, status and lot, against the ERP's snapshot;
  - each mismatch links to the record that caused it and offers a repair (retry, repost, or adjust through an approved movement).
- **Audit:** every payload in and out is audited, with secrets and personal data redacted, and kept for a configured period.

### 9. Cutover

- Opening stock comes in by `opening_balance` (ADR-0006) and is cross-checked against the ERP's stock on the cutover date.
- Flows are switched on one at a time.

## ERPs without an API

- Where an ERP publishes no API documentation, its adapter starts with browser automation.
- Automation has known limits: selectors break when the ERP changes a screen (the approved screen design's "1 field moved" state), lookup by reference is limited, and throughput is low.
- The adapter must detect a changed screen before posting, and treat it as a data error, not a retry.
- **Action:** ask the client for API access and a sandbox (owner, D19).

## Consequences

- An integration framework design doc and contract come before the first connector task. The connector screens (CON-01 to CON-06) are built on that contract.
- `core/inventory`'s movement lines gain the stored ERP reference (§3); its outbox events gain the source document link (purchase order and line), which PO-linked receipts need.
- Each adapter is tested against a recorded or sandbox ERP, never only mocks. A capability list is part of each adapter's tests.

## Alternatives considered

- **One module per ERP, with no shared core.** Rejected: every adapter would re-solve ordering, retries, mappings and reconciliation, and the screens would differ per ERP.
- **An iPaaS or middleware product in front of every ERP.** Not ruled out per client: the generic adapter can talk to a client's existing middleware (an integration suite or message bus). loomtiq still needs its own outbox, idempotency and reconciliation.
- **Direct database access to the ERP.** Only as a last resort and read-only (the "database views" option in the approved screen design), never for writes.

## Amendment, 5 Dec 2026: an ERP's quantity precision, and transfers an ERP holds as purchase orders

Status: Accepted (CTO office, 5 Dec 2026).

**Context.** Quantities go wrong between a warehouse system and an ERP in a known way:

- ERPs set the decimal places of a quantity per unit, not per dimension. Pieces take 0, sets 2, lengths 3 and weights 4, and one dimension mixes them.
- An ERP truncates any quantity with more decimals than its unit takes. A system that stores more decimals than its ERP drifts from it lot by lot.
- A document whose lots, once truncated, no longer add up to its line is refused.
- Over-precise quantities arrive through supplier spreadsheets (a supplier's own unit conversion leaves six decimals) and through screens that allow the same number of decimals for every unit.
- Some ERPs hold a transfer between units as a **transfer purchase order** on the receiving unit, and they refuse a receipt whose lots don't add up to that order's line quantity.

§5 says unit mappings carry "factor and rounding per ERP". Rounding on the way out is exactly the silent cut that causes the drift.

**Decision.** §4, §5 and §7 change as follows.

1. **The unit mapping holds the ERP's decimal places per unit.** It is versioned and owned like every mapping (§5).
   - Outward quantities are never rounded.
   - A quantity with more decimals than the mapping allows is a data error (§6) that names the document, the line, the quantity and the allowed decimals.
2. **The entry limit in a connected branch.** While a branch has an active connection, a stock quantity entered or imported there may carry no more than the smaller of:
   - loomtiq's decimals for the unit (`platform/quantity`);
   - the mapped ERP's decimals for the unit.

   How it works:
   - `core/integration` serves that limit per branch and unit through a port.
   - Modules check it in their write path and serve it on each line of the read models that feed entry screens. Screens never hard-code a limit.
   - A unit with no mapping in a connected branch is refused at entry, with the reason. It is not left to fail later in the outbox.
   - If the limit can't be read, the entry is refused (rule 10). There is no default precision.
   - A branch with no connection uses loomtiq's unit decimals alone.

3. **Inward.** A quantity from the ERP with more decimals than loomtiq's unit allows waits in the inbox with the reason (§4). It is never rounded.
4. **Transfers held as transfer purchase orders.** An adapter declares in its capability list (§7) whether its ERP holds a branch-to-branch transfer as a transfer purchase order.
   - If it does, the transfer flow sends the receiving branch's lots so that they add up exactly to the order's line quantity. That needs no rounding, because every quantity already fits the ERP's decimals (point 2).
   - A difference is a data error before anything is sent.
   - This rule is only for these transfers. A receipt from a supplier follows points 1 and 2 alone.
5. **Cutover.** The opening-stock cross-check (§9) also lists every balance with more decimals than the ERP's unit takes, so the client fixes them before the first flow is switched on.

**Consequences.**

- The integration framework design doc defines the precision port and the transfer capability before the first connector task.
- Until `core/integration` exists, entry screens and imports (PUR-T08 to PUR-T10, inventory entry) apply loomtiq's unit decimals and read the limit from the server. When a connection is switched on, only the port's answer changes, with no change to screens or imports.
- Every new refusal has an error code with a catalogue message on web and mobile.

**Alternatives considered.**

- **Round on the way out.** Rejected: it causes the drift described above.
- **Round silently at entry.** Rejected: the user never sees the change. An import preview may show the rounded value as a warning, but the command still refuses anything over the limit.
- **Lower loomtiq's unit decimals to the smallest any ERP takes.** Rejected: ERPs differ per branch, and a branch with no ERP would lose precision it needs.

## Amendment, 21 Dec 2026: three channels, the interface table, and what a channel cannot confirm

Status: **Accepted by the owner and the CTO office, 21 Dec 2026**: points 1 to 6. Anything marked "needs separate approval" is not decided here. This changes §3 (idempotency at the ERP, the stored reference, reversal) and the last alternative ("Direct database access to the ERP"). It also records two exceptions to root rules 1 and 2 (point 2).

**Context.** The first outward slice (goods receipt, issue, return, transfer, adjustment, status change and reversal) must reach ERPs that offer very different doors: a shared folder, a database the ERP polls, a message broker. §3 assumes every ERP can be asked "did you already post this reference?", that its reply carries a document number, and that the number can be written on loomtiq's line. Checked in the repository:

- `core/integration` does not exist yet, and no outbox writer exists in inventory.
- `movement` and `movement_line` are append-only by grant and trigger (`core/inventory/infra/migration.json`, migration `0010_append_only_guard.sql`). Nothing can be added to a line afterwards.
- A movement with a source document cannot be reversed, and no goods-receipt reversal command exists.
- An audit value is limited to 8 KiB (`platform/audit/README.md`).
- RLS as loomtiq uses it trusts the `app.tenant_id` setting of the connection. That is right for loomtiq's own login and wrong for a login handed to an outside system, which can set that value to another tenant.

**Decision.**

1. **Three channels, chosen per connection, built in this order.** They are the **file drop**, the **interface table** and the **message queue**.
   - Ordering, retries, the error queue and reconciliation are shared (§3, §6, §8). Only the adapter differs.
   - A connection names one channel.
   - **The queue adapter waits for a named broker.** Its client library is a new dependency and **needs separate approval**. The port is shaped for it now and no queue code is built.
   - A built-in SFTP client is not built and also needs separate approval. An operator can run an SFTP server over the same folder for a remote ERP, which needs no code here.

2. **The interface table is loomtiq's own, in a separate database per connection.**
   - loomtiq owns the tables. They hold the frozen outbound documents and their lines. The ERP reads them and writes back **only a posting status**: the status, the ERP's document number and year, an error code and message, and the posting time. It cannot insert, delete or change anything else.
   - **loomtiq still never connects to the ERP's own database and never writes to it.** The last alternative above stands for the ERP's database, as written.
   - The ERP's login is a separate database login on that one database: read on both tables, update on those columns only, a connection limit, an address allow-list and TLS.
   - A reply from the ERP is outside input. Each is size-limited, checked by zod, and can settle only a delivery of its own connection.
   - **What this means for the root rules, stated openly.**
     - **Rule 1 (tenant isolation by the database).** These tables have no `tenant_id` and no row-level security. The boundary is the database: it holds one connection's rows, so another tenant's rows are not there. This is an exception to rule 1, for this database only.
     - **Rule 2 (one write path).** The ERP's status update does not pass `@loomtiq/write`, because it is made by an outside system, in a database that is not loomtiq's. loomtiq's own tables change only when it reads the status, validates it and records it through a command with a `commandId` derived from the delivery, the attempt and the content, so a reply read twice is a replay. This is an exception to rule 2, for this database only.
     - Both exceptions are limited to the interface table's database. Nothing else in the product may use them.
   - **Needs separate approval:** running that database on a second database server in production, putting it on the production server, opening it to a customer's network, and the file that provisions it (a `*.sql-escape.ts` file, which the CTO office reviews). Until they are approved, the file drop is the channel in use.

3. **A channel that cannot be looked up relies on the receiver, and a person decides where arrival cannot be told.** §3 says "before any retry, look the record up by that reference". That holds only where the channel allows it:

   | Channel         | Lookup                                                                                                            | If it cannot tell                                                                          |
   | --------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
   | Interface table | Exact: select by reference and attempt                                                                            | Not possible while the database is reachable                                               |
   | File drop       | The file in the sent folder, the ERP's read folder or an acknowledgement: found. Still in the work folder: absent | The delivery goes to the error queue and a person chooses "arrived" or "send again"        |
   | Queue           | None                                                                                                              | Resend with the same reference. The receiver must refuse a reference it has already posted |
   - **The receiver's duty.** A receiver on a channel that cannot be looked up must refuse a reference it has already **posted** and must accept one it **rejected**, because a corrected resend keeps its reference with a higher attempt number.
   - A timeout is still "outcome unknown". It looks up first where it can, and never resends by itself where it cannot.

4. **The ERP document number is stored beside the movement, not on its line.** §3 says the ERP's reference is stored on loomtiq's line. That table is append-only (above). The number is stored in a table of `core/integration`, keyed by the movement and the line, with the system, the document number, the year where the ERP has one, and the mapping version used. Reversal and reconciliation read it from there. The Consequences line "movement lines gain the stored ERP reference" no longer applies; the outbox events still gain the source document link.

5. **A flow without acknowledgements ends at "sent, not confirmed", never "posted".**
   - "Posted" is reserved for an ERP document number. A delivery on a flow with no acknowledgement ends in its own final state, `sent_unconfirmed`, shown as "Sent, not confirmed".
   - Its **reversal carries the reference only**, because there is no ERP document number to carry. A reversal of a delivery that was never sent cancels both, as §3 says.
   - A flow with no acknowledgements is allowed only by a named person's choice, with the daily stock check running. Acknowledgements are expected by default.
   - A delivery that waits for an acknowledgement and is overdue raises an alert. It never resends by itself.

6. **Two readings of §6 and §8, confirmed.**
   - "Stop after 3 tries" is a maximum. A failure found before sending, such as a missing mapping, is not repeated blindly.
   - Every payload is stored whole in `core/integration`'s own table, because an audit value stops at 8 KiB. The audit row holds the payload's hash.

**Consequences.**

- The integration design doc and contract follow this amendment: the delivery states, the file and table formats, and the adapter port with a lookup that may answer "cannot tell".
- Each adapter's capability list (§7) states its channel, whether it looks up by reference and whether it acknowledges.
- The file channel needs one folder root per connection, set in the deployment and never in tenant settings, on a volume every API instance shares (as ADR-0021 already says for attachments).
- Inventory's design and the engineering standards still name `platform/connect` for the outbox. This ADR puts it in `core/integration`. Those texts are corrected when the integration design doc is merged.
- No new dependency, no raw SQL file and no second database server are decided here.

**Alternatives considered.**

- **The ERP's reference on the movement line.** Rejected: the line is append-only by rule 7, and a column added later would need updates.
- **An interface table in the main database, with the usual row-level security.** Rejected: an outside login could set another tenant's id and read its rows.
- **Direct writes into the ERP's database.** Rejected, as above.
- **One channel only.** Rejected: ERPs differ, and the shared parts are most of the work.
- **Call a flow with no acknowledgement "posted".** Rejected: it would claim a document number loomtiq does not have, and its reversal could not cite one.
