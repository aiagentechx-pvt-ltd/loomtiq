# gate

Tier `core`. Postgres schema `gate.*`. Nx tags: `tier:core`, `module:gate`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/gate`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

| Term          | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gate visit    | One vehicle's stay at the gate, from gate-in to gate-out.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Gate-in       | The moment the gate records a vehicle arriving. Needs `gate.visit.save`. The server stamps the instant.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Gate-out      | The moment the gate records the vehicle leaving. Needs `gate.visit.edit`. The server stamps the instant, and the visit's expected receipts can be named by a new visit. Allowed whatever the unloading state. A gate-in of the same vehicle also records it for a visit whose receipts are all voided; that needs only `gate.visit.save`.                                                                                                                                                                                                                                                           |
| On site       | A gate visit that has a gate-in and no gate-out yet. An expected receipt may sit on only one on-site visit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Gate arrivals | `findGateArrivals(tx, expectedReceiptIds)` gives the newest visit for each expected receipt id the caller's scope can see: visit id, gate-in, gate-out and every expected receipt of that visit. An id with no visit is absent. One query. The host hands this to purchasing.                                                                                                                                                                                                                                                                                                                       |
| Visit details | What the guard records beside the vehicle at gate-in: driver phone, container, seal, invoice and delivery note references, the weighbridge gross weight and the invoice gross weight (each a value with a unit). All optional; a visit recorded without them reads back with null details. Written at insert, never updated. Also the security checks (`gate_visit_check`: one row per answered key, passed or not) and the photos (`gate_visit_photo`: one row per `platform/files` attachment id); a visit with none reads back `checks: []` and `photoFileIds: []`, each list in the order sent. |

Permission keys: `gate.visit.view`, `gate.visit.save`, `gate.visit.edit`.

## Commands

`recordGateInCommand({ branchId, ports })` is a command factory: the host builds it per request with the principal's active branch. It checks each expected receipt through `GatePorts.lookupExpectedReceipts` (exists, submitted, caller's branch). In the same transaction it then gates out the on-site visits of the same vehicle number at the branch whose expected receipts are all voided (`gateOutVoidedVisits`), each with its own audit row: a replaced delivery cannot move its visit, so the vehicle is recorded in again and would count twice. The number must match as typed; a visit with a receipt that is live or not visible stays on site. Last it inserts the visit and links, and maps a unique violation on the on-site index to `expected_receipt_on_site`. Gate imports no peer module; the host wires the ports. It also stores `details` on the visit row (nullable columns, six-decimal weights with a unit code check) and lists each detail that was sent as an audit field (`seal_ref`, `gross_weight` as `value unit`, and so on); details left empty are not listed. The checks are audited as one `checks` field (`seal_intact: passed`, `vehicle_clean: failed`) and the photos as `photo_file_ids`. Each photo id is attached to the visit through `@loomtiq/files` (`attachToRecord`, record `gate` / `gate_visit`) in the same transaction, so a file that is not available, not the caller's or held by another record refuses the gate-in with WRITE-001 on `attachments`. No photo-view route yet.

`recordGateOutCommand({ branchId })` sets `gate_out_at` and frees the visit's expected receipts. The state is the guard: an update that only matches a visit of this branch with no gate-out, so a second or racing gate-out is refused with `gate_visit_already_out`, and an unknown id or another branch's visit with `gate_visit_not_found`.

The reads (`readOnSiteVisits`, `readGateVisit`) run in the caller's scope. `readOnSiteVisits(caller, query)` gives one page (`pageSize` default 50, `pageToken`), newest gate-in first, with `nextPageToken` while another page exists. `total` is every visit on site in the caller's scope, counted by one query beside the page read, so it does not change with the page size. Both queries read `gate_visit_on_site_idx`, a partial index of the visits with no gate-out by branch and newest gate-in, so visits that have left do not slow them. Expected receipt numbers come from `GatePorts.lookupExpectedReceipts`, one call for the whole list.

## Routes

| Route                               | Key               |
| ----------------------------------- | ----------------- |
| `POST /v1/gate/visits`              | `gate.visit.save` |
| `POST /v1/gate/visits/:id/gate-out` | `gate.visit.edit` |
| `GET /v1/gate/visits/on-site`       | `gate.visit.view` |
| `GET /v1/gate/visits/:id`           | `gate.visit.view` |

Both commands refuse with AUTH-006 when no branch is active. The reads need none.

## Screen

`@loomtiq/gate/ui` exports `GateScreen`, the HTTP and memory gate ports, and the sample. The web route `purchasing/gate` (`gate-page.tsx`) loads expected receipts from the inbound board (stage `expected`) and waiting status from purchasing, then passes both into the screen. Gate UI imports no purchasing code. Waiting figures refresh on load, after each action, and every 60 seconds (`WAITING_REFRESH_MS`) while the browser tab is visible. A hidden tab asks for
nothing and refreshes once when it is shown again. Visit links are found by expected receipt through
`gate_visit_expected_receipt_receipt_idx` (tenant, expected receipt), a full index beside the partial unique one.

The gate-in card has a scan field only when the page passes `findGatePass` to `GateScreen`. A scanned gate pass code (`gatePassCode`) calls it: a pass for a `submitted` expected receipt shows the verified card (with an On time, Early or Late chip by date), replaces any ticked receipts with its one receipt (adding it when it is outside the loaded choices), hides the receipt picker, fills vehicle and driver, and clears the seal field so the guard types the seal on the vehicle (the card's seal chip compares it with the pass's seal); a pass for any other status, no pass, or a failed lookup shows a message and leaves the form alone. Any other text is matched to an expected receipt number among the choices, ignoring case; that receipt is ticked and the picker shows. Every field stays editable. `GateScreen` also takes `weightUnits` (a `LookupOption` list of mass units for the two gross weights; without it the weight fields are off with a reason line), `weightUnitsFailed` (`{ onRetry }`, set when the host could not read the units: the card says so and offers Try again) and `weightTolerance` (`{ percent }`, a decimal string from 0 to 100; without it, or when invalid, the variance line shows no verdict). The host passes neither yet.

The Gate in / Gate out switch at the top right of the page chooses what the left column shows: Gate in keeps the New gate-in card (and the Gate out card sits under the on-site table), Gate out replaces the card with the Gate out card. The New gate-in form stays mounted while hidden, so a half-typed gate-in and a running photo upload survive a look at Gate out. The vehicle button in an on-site row selects that vehicle; the Gate out card then shows its gross in weight and tare out, net received and invoice net as Not set, and the row's Gate out button still records the gate-out in one click (only gating out the selected vehicle clears the selection).

## Troubleshooting

| Symptom                                               | Likely cause                                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------------------------- |
| Gate-in refused with `expected_receipt_not_found`     | The id is unknown, out of the caller's scope, or belongs to another branch      |
| Gate-in refused with `expected_receipt_not_submitted` | The expected receipt is still a draft or already voided                         |
| Gate-in refused with `expected_receipt_on_site`       | That expected receipt is already on a visit that has not left                   |
| Gate-in refused with WRITE-001 on a `details` field   | A weight is zero or has no unit, or a reference is empty or too long            |
| Gate-in refused with WRITE-001 on `attachments`       | A photo id is not an uploaded, available file of the caller, or is held already |
| Gate-in or gate-out refused with AUTH-006             | The caller has no active branch                                                 |
| Gate in or a row's Gate out says "The result is not known" and stays locked | The answer was lost (no network, a 5xx, an unreadable answer). The next press sends the same id, body and business date, also after midnight. After a reload or a new sign-in the same person is offered it for 7 days (`useHeldCommand`) |
| Gate-out refused with `gate_visit_already_out`        | The vehicle already has a gate-out; a retry with a new command id lands here    |
| Gate-out refused with `gate_visit_not_found`          | The id is unknown, out of the caller's scope, or the visit is in another branch |
| A visit is missing from the on-site list              | It has a gate-out, or the caller cannot see its branch                          |
| A vehicle is on site twice after its delivery was replaced | Its number was typed differently the second time, or the old visit also brings a delivery that is not voided. Record the gate-out of the old visit |
| Weight fields are off with a reason                   | The host passes no `weightUnits` (the catalogue is empty)                       |
| Weight fields are off with "could not be read"        | The host passes `weightUnitsFailed`: its read of the unit catalogue failed      |
| No verdict on the variance                            | No `weightTolerance` is set, or the one passed is not a decimal from 0 to 100   |
| Variance not compared                                 | The two weights are in different units                                          |
| A vehicle is missing from the first 50 on site        | The list is paged, newest gate-in first: use `pageToken` or "Load more"         |
| On-site read refused with WRITE-001 on `pageToken`    | The token is not one the server gave: pass `nextPageToken` back unchanged       |
| Arrivals miss a receipt that was at the gate          | The caller cannot see that branch, or the receipt was never linked to a visit   |

A kept gate-in holds the driver's name and phone in the browser. They are deleted 7 days after the send, the next time the app or a screen that keeps commands is opened.
