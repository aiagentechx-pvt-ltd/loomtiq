# ADR-0031: Supplier portal: supplier users sign in to the client's loomtiq and see only their own documents

| | |
| --- | --- |
| Status | **Accepted by the owner and the CTO office, 14 Dec 2026**: D1 to D9 as written, and the recommended default for every question in "Decisions on open questions"; **amended 26 Dec 2026**: a supplier sees the prices of its own order lines |
| Builds on | [ADR-0025](0025-purchasing-and-goods-receipt.md) (D27, §6), [ADR-0008](0008-idempotent-commands.md), [ADR-0016](0016-foreign-keys-and-module-boundaries.md), [ADR-0020](0020-menu-model.md), [ADR-0022](0022-branch-step-in-the-product.md), technical plan D30 |
| Changes | Technical plan D30 ("no portal") for the supplier portal only. A customer portal still needs its own ADR |

## Context

- Owner decision D27 (ADR-0025): the supplier portal comes later, and a supplier's packing list must later be submittable by a supplier user. Technical plan D30 says a portal needs its own ADR. This is that ADR, for suppliers only.
- The documents are ready for it:
  - An expected receipt records who submitted it (`submittedBy`: `buyer` or `supplier`).
  - The gate pass records who issued it (`issuedBy.kind`, the same two words).
  - The inbound board, the purchase-order list and the open-order-line read can take a supplier filter. ADR-0025 §6 asks for one on every query, and a read by id has none today.
  - The packing-list template, preview and commit exist for buyers.
- Identity today:
  - IAM signs people in by login ID (the employee code). A login ID is unique within one customer, and an IAM organisation is one tenant.
  - IAM has no provisioning API. Access creates logins in process through `IdentityDirectory.createLogin`, with an identity check and a temporary password shown once.
  - `core/access` holds users (`app_user`), roles and scope assignments (branch, company, unit, corporate).
  - Once a tenant has employees in Workforce, access refuses a sign-in code Workforce does not know (AUTH-010).
  - Every user takes a `named-user` seat.
- Row-level security knows a session's tenant, branches, companies and user (`app.tenant_id`, `app.branch_ids`, `app.company_ids`, `app.user_id`). It knows nothing about suppliers.
- The API has no request rate limits. IAM throttles sign-in attempts.
- The mockups `SUP-Home`, `SUP-PackingList` and `SUP-GatePass` show a supplier shell with the supplier's name, its purchase orders, its packing lists and a printable gate pass. They also show more than this ADR covers: accepting orders, claims, a scorecard, vehicle loading, RFID tags, SMS and a signed QR.
- Rules of the root `AGENTS.md` that bind the choice:
  - rule 1: tenant isolation in the database;
  - rule 2: one write path;
  - rule 6: module boundaries;
  - rule 7: history never changes;
  - rule 8: nothing about an industry in core;
  - rule 10: never weaken a control;
  - rule 11: idempotent commands.

## Decision

### D1. A supplier user is a login in the client's organisation, bound to one supplier

- A supplier user is a person at a supplier who signs in to the client's loomtiq to send packing lists and gate passes for that supplier.
- It is an ordinary IAM login in the client's organisation, so it belongs to the client's tenant. It is never a separate tenant, and it never sees another tenant. A person who supplies two clients has two logins, one at each client's address.
- Access records two facts on the user row:
  - `user_kind`: `staff` or `supplier`;
  - `party_id`: the supplier, a `master_data.party` with the role `supplier`, as a checked id under ADR-0016.

  A database check makes them agree: a supplier user has a party, and a staff user has none. The party never changes. A person who moves to another supplier gets a new login.
- One supplier user acts for exactly one supplier. A supplier can have many users.
- A supplier user may act only while it is active and while its party is active and has the supplier role.

### D2. Sign-in: the same IAM, the same page, a supplier login ID

- Supplier users sign in at the client's own address, on the same sign-in page as staff. They get the same password rules, forced first change, throttle, session policy and sign-out. IAM does not change.
- The supplier kind lives in access, not in IAM.
- The login ID convention tells people apart and keeps codes from colliding: `<supplier code>.<name>`, such as `SUP-0142.asha`. Access refuses a supplier login ID that does not start with the supplier's code and a dot, or that Workforce knows as an employee code.
- Supplier users are not employees, so access skips the Workforce check for them. Their access ends when an administrator deactivates the user, or when the supplier is made inactive in master data. Access checks the user and its supplier again on every request, as it checks the Workforce status of staff. A Workforce exit never disables a supplier login.
- A supplier user takes a `named-user` seat like any other user (Q5).

### D3. A buyer invites a supplier user

- A buyer with the new key `access.supplier-users.save` invites a person for one supplier, giving:
  - the login ID and the name;
  - a role;
  - the branches the supplier delivers to, each in the buyer's own scope;
  - the identity check (who checked, how, when) that IAM already requires.
- Access then:
  - creates the login through `IdentityDirectory.createLogin`;
  - takes the seat;
  - stores the user, its kind, its party and its branch assignments in one audited write, through `provisionUser`, the path `createUser` and `fulfilAccessRequest` share.
- The temporary password is shown once to the buyer, who passes it to the supplier's contact outside loomtiq. There is no email or SMS invitation yet.
- The role must hold only keys a supplier may hold (D5). Otherwise the invitation is refused.
- The command carries a `commandId` (rule 11). Its receipt is checked before the login is created, so a repeat returns the same user without a password, because the password is never stored. A new password is a reset.
- Access commands carry no `commandId` today, and `provisionUser` refuses a login ID that is taken. How the receipt wraps the IAM call is Q7.

### D4. The database decides which rows a supplier user sees

- **The database works out a session's supplier itself.** It never takes it from the request or from application code.
  - Access adds one function, `access.session_party_id()`. It returns the `party_id` of the user named by `app.user_id` in the tenant `app.tenant_id`. It returns null for staff and system users.
  - `app.user_id` is already set on every transaction. So no code path can leave the supplier out by mistake, and a supplier session cannot turn into a staff session while its user row exists.
  - Another module's policy may call this one function. Nothing else of access is used from SQL.
- **A user with no access row reads as staff.** The function cannot tell such a user from a system caller, so it returns null and the policy passes every row. Two rules keep supplier logins out of that case:
  - the invitation writes the user row in the same step that creates the login, and the login is discarded if that write fails, as `provisionUser` does today;
  - a first sign-in (`readOrCreateUser`) never creates a row for a login ID shaped like a supplier login (D2). It refuses the sign-in instead, and an access test proves it.

  Whether the function should fail closed for an unknown user instead is Q20.
- **An exception to ADR-0016.** ADR-0016 keeps each module's migrations free of the others. Purchasing's policy migration needs access's function to exist, so:
  - the access migration that adds the function sorts before the purchasing migration (migrations run in one order: journal time, then schema);
  - purchasing's integration tests migrate access first.

  This is the only cross-module dependency in SQL (Q19).
- **Branch scope stays as it is.** A supplier user's branch assignments are the branches its supplier delivers to. Its session therefore has real branch and company ids, so these keep working unchanged:
  - number series, which are company-owned;
  - audit rows, whose branch must be one of the session's branches;
  - the "at the active branch" rules of the existing commands.
- **Every purchasing table gets a second policy, `party_scope`.** It is restrictive: PostgreSQL ANDs it with `tenant_isolation`, so it can only narrow what a session sees. A session with no supplier (staff) passes it on every row. The supplier is read once per statement. Each table is one of three kinds:
  - **Own rows**, for tables with a supplier column: `purchase_order`, `expected_receipt`, `goods_receipt`. A supplier session sees only rows whose `supplier_id` is its supplier.
  - **Rows that follow their parent:** a row is visible to a supplier session only when its parent row is.
    - `purchase_order_line` follows its order.
    - `expected_receipt_line`, `expected_receipt_unit` (a declared package) and `gate_pass` follow their expected receipt.
    - `expected_receipt_unit_attribute` follows its package, the `expected_receipt_unit` row.
    - `goods_receipt_line` follows its goods receipt.
  - **Closed to suppliers:** every other purchasing table. That is discrepancies and their photos, unloading events, waiting terms and charges, and package weighings. A supplier session sees none of their rows.
- **What a supplier session may change.** It inserts and changes only its own expected receipts, their lines and packages, and their gate pass. It never changes a purchase order or a goods receipt. It may lock its own order lines, because the submit path's quantity check takes them `FOR UPDATE`, and PostgreSQL checks the update policy for a lock. The purchasing schema task writes the policies per command (select, insert, update, delete) and tests each.
- **Goods receipts.** A supplier session sees its own goods-receipt headers and lines, so open quantities and the tolerance check stay right (rule 10). The portal does not show them in this version.
- **New tables.** A new purchasing table must say which of the three kinds it is. A purchasing test fails until it does.
- **Where the policy SQL lives.** The policies are a purchasing migration, written by a purchasing `*.sql-escape.ts` helper that the CTO office reviews. If a second module needs supplier rows, the helper moves to `platform/tenancy`.
- **What the database does not cover.** At the database level, a supplier session can still read:
  - tenant-owned tables: master data (every party, item and unit), access, settings, files and audit;
  - branch-owned tables of other modules at its branches, such as stock, gate visits and inspections.

  Only the API (D5) protects those. The next hardening step is a separate database role for supplier sessions, with table grants (see Alternatives).

### D5. The API lets a supplier user reach only the portal

- **Portal routes.**
  - They are in purchasing, under `/v1/purchasing/supplier-portal/…`, in their own controller.
  - Each takes the supplier from the signed-in user, never from the query or the body.
  - The application layer checks again. A supplier user who names another supplier is refused with a new purchasing refusal, `supplier_not_yours`.
- **New keys:** `purchasing.supplier-portal.view` and `purchasing.supplier-portal.save`.
- **The supplier role** holds:
  - those two keys;
  - the keys of the commands the portal runs inside: `purchasing.expected-receipt.save`, `purchasing.expected-receipt.edit` and `purchasing.gate-pass.save`.

  The write path checks those keys as it does for staff, so nothing is granted behind the role's back.
- **The access guard refuses supplier users by default.** It lets them through only to:
  - routes whose key is a supplier-portal key;
  - the access routes marked open to suppliers: their own session, menu, working context, branches, profile, password and preferences.

  Every other route is refused with 403, even when the role holds its key. For example, `POST /purchasing/expected-receipts` is refused.
- **Menu.** A supplier user's menu shows only the supplier-portal menus.
- **Key lists.** Purchasing exports both key lists from its `index.ts`, and the host passes them to access. Access names no purchasing key.
- **Plan.** The portal belongs to the existing `portals` plan feature (`platform/entitlements`). In a tenant whose plan lacks it, access refuses an invitation and refuses supplier users at sign-in. Purchasing alone does not bring the portal (Q21).

### D6. What a supplier user can do in this version

- See its open purchase orders at its branches.
- Download the packing-list template.
- Upload a packing list, check the preview and submit it. Submitting makes a submitted expected receipt with `submittedBy: supplier`.
- Issue and print the gate pass of its submitted expected receipt, with `issuedBy.kind: supplier`. There is one pass per expected receipt, as for staff.
- Change its own password and sign out.
- **Not in this version:**
  - accepting or rejecting orders;
  - claims and the scorecard;
  - vehicle loading, labels and RFID;
  - SMS and PDF;
  - the signed QR;
  - revision alerts, notifications and search;
  - the factory status of a delivery.

### D7. Audit

- **Portal writes.** Every portal write goes through `@loomtiq/write` with the supplier user as the actor. It is permission-checked, validated and audited like a staff write. The documents themselves say a supplier made them (`submittedBy`, `issuedBy.kind`).
- **The invitation.** It is audited in access as the existing `access-change` activity (rule `user-created`). Its row carries `user_kind` and `party_id`.
- **Sign-ins.** Sign-ins and failed sign-ins reach the security audit log from IAM, as today.

### D8. Rate limits

- **Limits.** The access guard limits supplier users, in each API process:
  - 120 requests a minute per user;
  - 20 portal writes a minute per user;
  - 600 requests a minute per client address.
- **When a limit is passed** the answer is 429 with a new access refusal, `rate_limited`, and `Retry-After`.
- **The client address** is `request.ip` under `TRUSTED_PROXY_HOPS`. `X-Forwarded-For` is never read directly.
- **Staff** are not limited by this ADR.
- **Several processes.** The limits are counted in each process. With several API processes, a user can make that many times more requests. A shared limit is later work.
- **Unchanged.** Sign-in throttling stays in IAM, and the upload size limits on the packing-list routes stay as they are.

### D9. Screens

- **Same app.** The portal is the same web app at the same address.
- **Portal frame.** A supplier user gets:
  - the supplier's name and code where staff see the organisation;
  - the portal menu only;
  - the existing chrome colour nearest to the mockup's rail.
- **Screens** are in `core/purchasing/ui`, built from `@loomtiq/ui` only. They follow `SUP-Home`, `SUP-PackingList` and `SUP-GatePass` for the parts in D6. The printed gate pass reuses the staff gate-pass sheet.
- **The buyer's invite screen** waits for a mockup.

## Consequences

- **`core/access`:**
  - two columns on `app_user`, and the function `access.session_party_id()`;
  - supplier sign-in, unlock and reactivation without the Workforce check;
  - a supplier port that the host wires to master data;
  - the deny-by-default guard and the rate limits;
  - the invite route and the key `access.supplier-users.save`.
- **`core/purchasing`:**
  - the `party_scope` policies, in one migration after the gate pass table;
  - `submittedBy` and `issuedBy.kind` taken from the signed-in user;
  - the portal home read and the portal controller;
  - two keys and two key lists;
  - the portal screens.
- **`core/contracts`:** a new `supplier-portal.ts`. `access.ts` starts to export `identityCheckSchema` and the user-name rule, which are private today.
- **Hosts:**
  - The API wires the supplier port and the key lists. Its demo seed adds a supplier role. The seed makes roles only today, so a demo supplier user is made through the invite route.
  - The web app gets the portal frame and the routes.
- **Unchanged:** IAM, `platform/tenancy`, `platform/db`, `platform/auth`, and the existing policies and contracts.
- **Documents:**
  - `design/README.md` gains this ADR's row.
  - Technical plan D30 gains "Changed by an ADR", in its section and in the summary table.
  - After acceptance, `purchasing-design.md` §12 moves the portal out of "Later", and the supplier-portal row of `design/tasks/warehouse-ui/README.md` points to this ADR.
- **Cost:**
  - A supplier session pays one lookup per statement, plus one parent lookup per child row.
  - A staff session pays a null check per row.
  - The purchasing schema task measures the inbound board before and after.
- **Risk:** D4 names what the database does not cover. There, the guard and its tests are the only control.

## Alternatives considered

| Option | Why not |
| --- | --- |
| A separate tenant per supplier, or a separate portal database kept in sync | A supplier writes the client's documents. Across tenants, row-level security forbids that. A synced copy would be a second write path (rule 2) that can drift |
| Filtering in the API only | One forgotten filter leaks another supplier's orders and prices. The CTO office asked for the database to decide |
| Carry the supplier in the signed-in user's context, as a new `app.party_id` setting | It has the same shape as the branch scope. But when the supplier is missing, the policy must let everything through, or staff sessions break. One code path that copies the context without it, as `verifiedAuthOnly` would today, shows a supplier every supplier's rows. Making the field required changes every place that builds a signed-in user's context: dozens of files across most modules, most of them tests. Reading the supplier from `app.user_id` cannot be dropped |
| An empty branch scope for suppliers plus a permissive supplier policy, closed by default everywhere | Stronger by default. But number series are company-owned, so submit could not take a number. Every command that checks the active branch would need a second scope model |
| A `supplier_id` column on every child table | It gives the same guarantee, but needs six new columns, migrations that fill them on stored rows, and changes to every insert. Following the parent needs no data change. Revisit if the cost measurement says so |
| A supplier kind and a `login_kind` claim in IAM | Needs an IAM migration and a change to token parsing in `platform/auth`. Today it would only repeat the access row. It becomes worth it when suppliers need their own sign-in or session policy; IAM's policy already has an application level |
| A separate database role for supplier sessions, with table grants | The strongest option: every table not granted is closed. But every table the write path touches needs a grant (audit, receipts, number series, files, settings), and each new module must remember to add one. Recorded as the next hardening step |
| Reuse the staff routes with a supplier filter | Staff routes take the supplier from the query or the body, so one forgotten route serves any supplier. Separate portal routes and a deny-by-default guard can be checked |
| An email or link invitation | loomtiq sends no mail, and IAM keeps no addresses. The buyer passes the temporary password on, as the support desk does for staff |
| A separate supplier web app | A second deployment, OIDC client and shell for three screens. The same app with a portal frame reuses the session, the kit and the branch step |

## Decisions on open questions

Each question has a recommended default. On 14 Dec 2026 the CTO office accepted every recommended default.

| # | Question | Recommended default | CTO office answer |
| --- | --- | --- | --- |
| Q1 | Where a session's supplier comes from | **From the database:** `access.session_party_id()` over `app.user_id`. This means no change to `platform/db`, `platform/tenancy` or `platform/auth`, and nothing in application code can drop the supplier. The alternative is an `app.party_id` setting from the signed-in user's context: it can fail open, or it means making the field required in many files | Accepted (default) |
| Q2 | The exposure D4 accepts: tenant-owned tables (master data, access, settings, files, audit) and other modules' branch tables are protected only by the API guard | **Accept for the first version.** The next hardening step, a database role for supplier sessions with table grants, comes as an ADR amendment before an external security test or a second portal | Accepted (default) |
| Q3 | The brief asked for "a supplier login kind" in IAM | **Keep the kind in access (`app_user.user_kind`); IAM does not change.** Add an IAM kind and claim only when suppliers need their own sign-in or session policy | Accepted (default) |
| Q4 | Supplier login IDs | **`<supplier code>.<name>`, refused when Workforce knows it as an employee code.** A supplier code with characters outside the login pattern is refused, and the message says to change the code | Accepted (default) |
| Q5 | Do supplier users take a seat? | **Yes, a `named-user` seat, with no change to entitlements.** This keeps "seats cannot be bypassed". A cheaper supplier seat is a commercial decision for later | Accepted (default) |
| Q6 | The identity-check method for an invitation | **Reuse the three existing methods.** A buyer usually picks `video-call` or `known-in-person` | Accepted (default) |
| Q7 | How a repeated invitation is recognised (rule 11) | **`executeCommand` with a receipt that stores `{ userId, loginId }` only, never the password; a repeat returns `issued: null`.** If `provisionUser`'s call to `IdentityDirectory.createLogin` cannot run inside a command step, fall back to the way `fulfilAccessRequest` recognises a repeat: the supplier and login ID identify a repeat, and the `commandId` goes on the audit row. The tech lead picks before the invitation task is ready | Accepted (default) |
| Q8 | The invite screen has no mockup | **Draw a small mockup (`ACC-SupplierInvite`) from the Users screen's create dialog.** The invite screen stays blocked until it exists. Meanwhile invitations go through the API | Accepted (default) |
| Q9 | Who issues the gate pass | **The supplier, for its own submitted expected receipt.** Staff can still issue one. Whoever issues first holds the one pass per expected receipt | Accepted (default) |
| Q10 | Can supplier sessions see their own goods-receipt rows? | **Yes, headers and lines,** so open quantities and the tolerance check stay right. The portal does not show them in this version | Accepted (default) |
| Q11 | Rate-limit numbers | **120 a minute per user, 20 writes a minute per user, 600 a minute per address, counted in each process,** as constants in access. Move them to settings if owners want values per tenant | Accepted (default) |
| Q12 | `@Authenticated` routes for supplier users | **Refused unless marked.** Only access's self-service routes are marked. Other modules' `@Authenticated` routes stay refused, and the screens show fallbacks | Accepted (default) |
| Q13 | The portal colour (`#123a5a` in the mockup) | **The nearest existing chrome colour (`ink`), with no kit change.** A new colour would be a `platform/ui` task with its owner | Accepted (default) |
| Q14 | How much of `SUP-Home` to build | **Two tiles from the read, the order table without acceptance tabs or columns, and shipments without factory status** | Accepted (default) |
| Q15 | The packing-list steps bar | **Our five steps, drawn in the mockup's `.steps` style.** The mockup's labels and loading steps are out of scope | Accepted (default) |
| Q16 | Deactivation | **Administrators use the existing Users screen.** Making the supplier inactive in master data blocks all its users at their next request. The Workforce exit consumer skips supplier users | Accepted (default) |
| Q17 | A separate session policy for suppliers (shorter idle time, no "keep me signed in") | **The same as staff for now.** Later through IAM's application-level policy | Accepted (default) |
| Q18 | The cost of the policies | **Measure the inbound board as staff.** If it is more than 20% slower, stop. The fallback is a `supplier_id` column on the child tables | Accepted (default) |
| Q19 | Purchasing's policies call access's `access.session_party_id()`: a cross-module dependency in SQL that ADR-0016 otherwise avoids | **Accept it as the one named exception.** The access migration sorts first, and purchasing's integration tests migrate access first. The alternative, the helper in `platform/tenancy`, would move a query on access's table into platform | Accepted (default) |
| Q20 | A session whose user has no access row reads as staff | **Keep null for an unknown user, and close the case for supplier logins** (D4): the invitation writes the row with the login, and a first sign-in never creates a row for a supplier-shaped login ID. Failing closed would need system callers marked in the session first | Accepted (default) |
| Q21 | Which plan sells the portal | **The existing `portals` feature.** Without it, no invitation and no supplier sign-in. A purchasing-only plan keeps the buyer uploading packing lists | Accepted (default) |

## Amendment, 26 Dec 2026: a supplier sees the prices of its own order lines

Status: **Accepted by the owner, 26 Dec 2026.** It adds one line to D6.

- **Decision.** On the page of one of its own orders, a supplier user sees the price of each order line with its currency, as the order line stores it ([ADR-0025](0025-purchasing-and-goods-receipt.md), Q3). It is read-only. A line that has no price shows none.
- **Why it is safe.** The database already lets a supplier session read only that supplier's orders (D4), so the price it sees is one it agreed to.
- **What stays out.** Totals, taxes, the waiting charge, and any price of another document. The upload and its template carry no price. Accepting or rejecting an order because of its price stays in "Not in this version" of D6.
- **Consequences.** The supplier's order read gains the optional price of a line, and the order page a price column (`SUP-Home`). No table changes.
