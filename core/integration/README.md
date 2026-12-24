# integration

Tier `core`. Postgres schema `integration.*`. Nx tags: `tier:core`, `module:integration`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/integration`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

The module sends the stock documents of a branch to the external system that keeps the books. The design is [design/integration-design.md](../../design/integration-design.md). `domain/` holds the rules: where an event goes, the record that is sent, unit decimals, retries and the stock comparison. `application/` holds the commands, the reads, the connection test and the ports, `api/` the routes.

## Glossary

| Term                | Meaning                                                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connection          | The setup of one branch's link to one external system: its adapter, settings, retry waits, sandbox switch and state. One per branch. Table `integration.connection`.                                                                        |
| Adapter             | The code that talks to one kind of external system. It lives outside this module, and a connection names it by its key.                                                                                                                     |
| Connection test     | A try of the stored settings by the adapter, as a list of steps that each say ok or failed. It is not stored.                                                                                                                               |
| Entry limit         | The most decimals a quantity may have in a unit where it is entered, in a branch that has a connection.                                                                                                                                     |
| Flow                | One kind of document sent on a connection, such as goods receipts or transfers. It is on, paused or off, and sends only events posted since it was switched on. Table `integration.flow`.                                                   |
| Sandbox switch      | While on, documents go to the adapter's sandbox and nothing reaches the real target.                                                                                                                                                        |
| Unit mapping        | The external system's code for one unit, and the decimals it keeps for it. Insert-only. Table `integration.unit_mapping`.                                                                                                                   |
| Mapping set version | One saved version of all the unit mappings of a connection. `connection.unit_mappings_version` is the one in force; 0 means that none was saved.                                                                                            |
| Outbox event        | The record of a stock change that inventory writes with the posting. Inventory owns it.                                                                                                                                                     |
| Intake              | The step that reads new outbox events and makes a delivery for each one a flow takes. `integration.intake_cursor` keeps how far it has read for a connection.                                                                               |
| Delivery            | The record that one outbox event must reach the external system on one flow, with its status and its retries. Table `integration.delivery`.                                                                                                 |
| Reference           | The delivery's id. The adapter writes it into the external document, so the document can be found before it is sent again. The design calls it the delivery's command id. It is not the `commandId` in the record, which is the movement's. |
| External reference  | What the external system answered: its document number, its year and its line numbers, and whether it was the sandbox.                                                                                                                      |
| Ordering key        | The movement a reversal undoes, or else the movement itself. Deliveries with one key are sent one at a time: a reversal waits until its original is final.                                                                                  |
| Attempt             | One try of a delivery, with what was sent and the result. Also one that stopped before the adapter was called. Insert-only. Table `integration.delivery_attempt`.                                                                           |
| Claim               | The worker takes a delivery for itself: status `sending`, until its lease ends.                                                                                                                                                             |
| Round               | One claim, the adapter calls for what it took, and their answers. A run has as many as it needs.                                                                                                                                            |
| Data try            | A try that failed because of the document itself. After three a person has to act; a failure found before sending stops at once.                                                                                                            |
| Transient failure   | A try that failed because the external system was down, throttled or unsure. It is tried again until it works, and does not count as a data try.                                                                                            |
| Run                 | One pass of a worker over a connection: intake and sending, or a stock check. A connection has one open run at a time. Table `integration.run`.                                                                                             |
| Lease               | The time until which a worker holds an open run or a delivery it is sending. When it has passed, the worker has stopped.                                                                                                                    |
| Error queue         | The deliveries that stopped and wait for a person: status `error` or `held`.                                                                                                                                                                |
| Backlog             | The deliveries of a branch that are not finished: on their way (queued, sending or waiting) or in the error queue.                                                                                                                          |
| Stock file          | The external system's stock by item and location, which a person uploads, with the time it was read. Insert-only. Tables `stock_snapshot` and `stock_snapshot_line`.                                                                        |
| Stock check         | The comparison of the stock file uploaded last with the balances here, daily or when a person starts it. Insert-only. Tables `stock_check` and `stock_check_line`.                                                                          |
| In flight           | An item and location whose balance changed after the stock file was read, or in the 10 minutes before, so a difference is not a mismatch.                                                                                                   |
| Reconciliation      | The screen where a person uploads a stock file, runs a stock check and reads the result.                                                                                                                                                    |

## Routes

| Route                                                           | Permission                        | What it does                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/integration/adapters`                                  | `integration.connection.view`     | The adapters this deployment installs, with the settings form of each.                                                                                                                                                                                          |
| `GET /v1/integration/connections`                               | `integration.connection.view`     | The connections of the caller's branches, each with its flows.                                                                                                                                                                                                  |
| `POST /v1/integration/connections/{id}/test`                    | `integration.connection.save`     | Tries the adapter with the stored settings and answers its steps. Stores nothing.                                                                                                                                                                               |
| `POST /v1/integration/connections`                              | `integration.connection.save`     | Connects the active branch. Every flow of the adapter starts off.                                                                                                                                                                                               |
| `POST /v1/integration/connections/{id}`                         | `integration.connection.save`     | Changes the name, the settings, the sandbox switch, the waits and the limits. The adapter never changes.                                                                                                                                                        |
| `POST /v1/integration/connections/{id}/state`                   | `integration.connection.save`     | Pauses or resumes the connection. While paused, documents queue and are not sent.                                                                                                                                                                               |
| `GET /v1/integration/connections/{id}/unit-mappings`            | `integration.mapping.view`        | The unit mappings in force, with who saved them and when.                                                                                                                                                                                                       |
| `POST /v1/integration/connections/{id}/unit-mappings`           | `integration.mapping.save`        | Saves the whole set of unit mappings as a new version. The `version` it answers is the connection's, raised by one, not the set's: read the set again before the next save.                                                                                     |
| `POST /v1/integration/connections/{id}/flows/{flowKey}`         | `integration.connection.save`     | Switches one flow on, paused or off, and raises the connection's version.                                                                                                                                                                                       |
| `GET /v1/integration/health`                                    | `integration.delivery.view`       | Each connection and each of its flows, with its open errors, what it sent in the last 24 hours, and when it last sent a document. A flow shows the first that applies of `off`, `paused`, `errors` and `healthy`. Documents that went to the sandbox count too. |
| `GET /v1/integration/backlog`                                   | `integration.delivery.view`       | How many documents of the active branch are on their way (`pending`) and in the error queue (`failed`), and how many of both were queued more than 24 hours ago. Documents for a sandbox count too.                                                             |
| `GET /v1/integration/runs`                                      | `integration.delivery.view`       | The runs since an instant, newest first, 100 at most. A stock check is a run too, and its counts are always 0.                                                                                                                                                  |
| `GET /v1/integration/deliveries`                                | `integration.delivery.view`       | A page of the error queue, oldest first, or of the deliveries in another status. `openCount` is the size of the error queue for the same connection and flow, whatever the status asked for.                                                                    |
| `GET /v1/integration/deliveries/{id}`                           | `integration.delivery.view`       | One delivery with its record, the answer, who closed it, and every attempt.                                                                                                                                                                                     |
| `POST /v1/integration/deliveries/retry`                         | `integration.delivery.save`       | Queues up to 100 deliveries again, or none when one is refused.                                                                                                                                                                                                 |
| `POST /v1/integration/deliveries/{id}/ignore`                   | `integration.delivery.save`       | Closes a delivery that is not to be sent, with a reason.                                                                                                                                                                                                        |
| `POST /v1/integration/deliveries/{id}/posted-manually`          | `integration.delivery.save`       | Closes a delivery that a person posted in the external system, with its number.                                                                                                                                                                                 |
| `POST /v1/integration/connections/{id}/stock-snapshots/preview` | `integration.reconciliation.save` | Names the problems of an uploaded stock file. Stores nothing.                                                                                                                                                                                                   |
| `POST /v1/integration/connections/{id}/stock-snapshots`         | `integration.reconciliation.save` | Stores an uploaded stock file with its lines. Refuses a file with any problem.                                                                                                                                                                                  |
| `POST /v1/integration/connections/{id}/stock-checks`            | `integration.reconciliation.save` | Compares the stock file uploaded last with the stock here, stores the check and answers it.                                                                                                                                                                     |
| `GET /v1/integration/connections/{id}/stock-checks/latest`      | `integration.reconciliation.view` | The latest check, a person's or the daily one. `null` when none ran yet.                                                                                                                                                                                        |

A change finds its connection by id in any branch of the caller's scope, not only the active one.

A refusal of this module answers 422 with a code of `integrationSetupErrors` or `integrationOperationErrors` in `@loomtiq/contracts`. A body that does not fit its schema or its address answers 400 (`WRITE-001`), a command id that is used again with other content 409 (`idempotency_conflict`), and a create or a backlog read without an active branch 403 (`AUTH-006`).

## Stock files

A form upload with the fields `file`, `takenAt` and, for an import, `commandId`. At most 5 MB and 20,000 rows.

- CSV or XLSX, told apart by the file's first bytes. A CSV is comma separated, in UTF-8, with a point before the decimals. An XLSX is read from its first sheet.
- The headings are those of `stockSnapshotHeaders` in `@loomtiq/contracts`, in any order. Other columns are ignored.
- Codes are loomtiq's, and match whatever their case. An item and location may appear once.
- An item or location that loomtiq does not know is not a problem of the file: the stock check lists it as only there.
- A CSV in another encoding is refused, because its codes would be stored with letters replaced.
- In an XLSX, a code that became a date or a formula error is a problem of its row.
- In an XLSX, a code of digits only must be stored as text. Stored as a number it has already lost its leading zeros.

## Stock checks

A check reads the stock file uploaded last and the branch's stock now, and stores the counts and each item and location that does not match. It changes no stock. The host's worker runs it daily for each connection of `readConnectionsDueForStockCheck`, with `scheduledStockCheckCommand` (#501).

- Only the branch's own stock counts, whatever its status. Places with the same location code are added up.
- A balance that changed after the file was read, or in the 10 minutes before, is in flight and not a mismatch. The margin covers a posting that was still being saved and clocks that differ. Its price: a real difference on stock that moved in those minutes shows only at the next file.
- A hold, a release or a reservation changes a balance too, so it also makes a difference in flight.

## Ports and adapters

`IntegrationModule.register` takes the database, the permission catalogue, the scope resolver, and `ports`: what this module reads from others, and the installed adapters (`application/ports.ts`). An adapter implements `IntegrationAdapter` (`application/adapter-port.ts`) in a module of its own, which imports only `@loomtiq/integration` and `@loomtiq/contracts`.

## Decimals where a quantity is entered

`entryDecimalsLimits(ports, tx, { scope, branchId, unitCodes })` tells a module that takes in quantities how many decimals each unit may have in a branch. It answers one of three things for each unit:

- `not_connected`: the branch has no connection, so this module sets no limit.
- `limit`: the smaller of our decimals and the external system's.
- `unit_not_mapped`: the branch is connected and the unit has no mapping. The caller refuses the quantity, because it could never be sent.

A connected branch therefore refuses every unit until its mappings are saved, also while the connection is paused or its flows are off. Map the units when you connect a branch.

## Intake

`takeOutboxEvents(caller, ports, connectionId)` takes in what is new for a connection. `runConnection` calls it first; it calls no adapter.

- It starts 10 minutes before the cursor, because a posting that commits late has an earlier instant than ones already read. An event that has a delivery on its flow already is left alone. It never reads from before the first flow was switched on.
- It reads pages of 100 events. Each page is read first, and then stored with the cursor in one command. A pass stops after about 1,000 new events, and the next one goes on from there. A pass that finds nothing new writes nothing, unless there is no cursor yet or the last event it read is more than a minute past it.
- When someone changes the connection, its unit mappings or a flow before a page is stored, the pass is refused with `connection_changed`. The pages before it stay stored, and the next pass reads the rest.
- The answer counts events of an unknown type (`notRouted`) once, in the pass that moves the cursor past them. It misses one that commits late, one read by a pass that failed on a later page, one posted at the very instant where the pass before stopped, and those of a pass that then finds another worker's run.
- A flow that is on or paused takes the events posted since it was last switched on. What was posted while it was off is never sent, also after it is switched on again.
- A reversal is taken only when its original has a delivery on this connection.
- An event whose record cannot be built becomes a delivery with status `error` and no record, so one bad document does not stop the others.

## Which events are still needed

`readNeededEventIds(tx, events)` tells the host's cleanup of the outbox which events must stay (#1337): those that the next intake pass of the branch's connection reads, and those with a delivery that is not finished. The others are deleted for good.

- A flow that is paused, or on while no worker runs, keeps every event since the last pass.
- The last events of a branch stay, because the next pass looks back 10 minutes.
- An event that no connection will read is not needed: a branch without a connection, events from before the first switch-on, or a connection whose flows are all off.
- It relies on three rules. Break none of them: intake never starts earlier than it did before (`intakeStartMs`), a flow that leaves off starts at the present instant (`planFlowSwitch`), and a finished delivery is never opened again.

## Sending

`runConnection` is one pass of the worker for a connection, in a run of its own. Each round of the run claims deliveries, calls the adapter outside any transaction, and records the answers.

**The run** (`openRunCommand`, `closeRunCommand`). A connection has one open run. Every claim extends its lease. When the lease has ended, the worker has stopped: the next pass closes that run and opens its own, and the stopped worker can claim nothing more. The sent and failed counts come from the attempts of the run.

**The claim** (`claimDeliveriesCommand`) locks the connection and does everything that needs no call:

- It first takes over what a stopped worker left as `sending`, also while the connection is paused. The outcome is unknown: the delivery waits to be looked up, or is `held` when the adapter cannot look up.
- It takes what is due and whose flow is on, oldest first, up to `sendsInParallelMax`. A reversal waits until its original is final. A flow that is paused or off sends nothing; what is queued waits for it.
- It builds a missing record again, and stores it.
- It skips a reversal whose original was ignored or skipped. A reversal goes to the sandbox when its original did.
- It stops a delivery (`error`) that has too many decimals or an unmapped unit, that has no record because a code or its stock event is missing, or that reverses a document when the adapter cannot, or when the original is real and the connection is in the sandbox.
- After an unknown outcome a delivery goes out again only as it went the last time. When the sandbox switch or the unit mappings have changed since, the worker only looks it up.
- The lease of a delivery is twice the adapter timeout plus 30 seconds, because a retry makes two calls.

**The try** (`askAdapter`) runs outside any transaction, and what goes wrong in it is an answer too:

- A delivery that was tried before is looked up by its reference first. Found: it is `delivered`, and nothing is sent.
- When the last outcome is unknown and the adapter cannot tell either, it is `held` for a person.
- When it was asked to send, an error, no answer within the adapter timeout, or an answer that cannot be stored is an unknown outcome.
- When only the look-up fails, nothing was sent. An unknown outcome stays unknown, and a known one counts as `system_down`.

**The record** (`recordAnswerCommand`) stores the attempt and the next status by the retry plan. The answer counts while the delivery has the version the claim gave it. A late answer that the document arrived also settles a delivery that is queued, waiting, held or in error. The counts of its closed run do not include it. A person's decision stays: when the delivery was ignored or marked posted meanwhile, only the attempt is added, and its message gives the number of the document that arrived. Any other late answer is dropped, because the worker that took over looks the document up.

`runConnection(caller, ports, { connectionId, stop })` is the whole pass: intake, then rounds until nothing is due, the external system is in trouble, 5 minutes have passed, or `stop` is given. A pass that finds nothing makes no run. While another worker's run is open, a pass does nothing, intake included. After an error the run stays open until its lease ends, so a fault is not repeated every few seconds.

## Acting on a delivery

A person can act on a delivery in the error queue (`error` or `held`), and on one that is `waiting`. Any other, also a `queued` one, is refused with `delivery_not_open`. Each action writes one audit row per delivery.

- **Retry** (`retryDeliveriesCommand`) queues up to 100 deliveries again, or none when one is refused. They keep their place in the queue, and their data tries start at 0. A `waiting` delivery with an unknown outcome is still only sent as it went the last time, or looked up. Retrying a `held` one says that the document did not arrive: look in the external system first.
- **Ignore** (`ignoreDeliveryCommand`) needs a reason. The document is not sent again, and neither is its reversal. When the outcome is unknown, look in the external system first: when the document is there, mark it posted instead.
- **Mark posted** (`markPostedManuallyCommand`) keeps the number and year that the document got in the external system, so that a reversal can name it.

## Permissions

A role can hold `integration.connection`, `integration.mapping`, `integration.delivery` and `integration.reconciliation`, each with `.view` and `.save`. Two keys are for system callers only and are never offered to a role: `integration.delivery-send.save` (intake and sending) and `integration.stock-check.save` (the daily stock check). The design calls them `integration.delivery.send` and `integration.stock-check.run`, but `send` and `run` are not actions the permission catalogue allows.

## Screens

The screens are in `ui/` and talk to the server through one port, `IntegrationApi`: `httpIntegrationApi` for the real routes, `MemoryIntegrationApi` with sample connections for tests and stories. The web app and the tests import them from `@loomtiq/integration/ui`.

- `HubScreen` is the connector hub: a card for each connection (its state, documents sent in the last 24 hours, open errors, last success), then a table of the outward flows with the health of each. A caller passes `onConnect`, `onOpenSettings` and `onOpenErrors` only when the user holds the permission; without one, its button is not shown.
- `SetupScreen` sets up one connection: adapter, settings, test, flows, retries, pause and resume. `connectionId` is null for a new one. Once it is saved, `onCreated` gets its id, so the caller can move to the address of that connection; without `onCreated` the screen opens the connection itself. Commands go one at a time. While the result of one is not known, the page is locked and offers to send the same command again. A flow switch or a pause keeps what is typed; the changes stay on the version they started from when someone else changed the connection too, so saving them is refused.
- `MappingScreen` maps Loomtiq's units to the codes and decimals of the external system. A save replaces the whole set with a new version. The caller passes the unit list (`units`), because this module does not import the one that owns it. "Check a mapping" tries a quantity against the rows on screen and sends nothing.
- `RunsScreen` shows the error queue: what stopped or is held, with Retry, Ignore and Mark posted manually. After every answer, also a refusal, the queue is read again. A user without the permission to act (`canAct`) only sees the documents. Below the queue: the details of the document opened, the open errors of each connection from the health read, and the recent runs. The period filters the runs only, so an old open error never leaves the queue unseen.
- `ReconcileScreen` shows the last stock check of one connection: its totals and every row that does not match, the largest difference first. A row that is on one side only counts with its whole quantity; rows in two units come last. With `canAct`, a person uploads a stock file and runs a check. The upload is previewed on the server after every change of the file or its time, and Import is on only when that preview found rows and no problem. The time is a time at the branch: one the clocks show twice that day means the earlier one.
- An adapter's name comes from the catalogue key `integration.adapter.<adapter key>.label`. An adapter without that text shows its key. Its settings use the keys the adapter gives, and its test steps `integration.test.step.<step key>`.

### Sync rules

- Loomtiq owns every outward flow: its value is the one that counts.
- A reversal goes after the document it reverses. Other documents do not wait for each other: an issue can go before its goods receipt.
- Each document carries one id, so a retry never makes a second document in the external system.
- Stock posted while a flow is off is never sent. Stock posted while it is paused waits and is sent later.

## Troubleshooting

| What you see                                                                               | Cause and fix                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `branch_has_connection` (`connection_tenant_branch_uk`)                                    | A branch has one connection, and this one already has it. Change that one instead.                                                                                                                                  |
| `connection_name_taken`                                                                    | Another connection of the company has this name, also one in a branch you cannot see. Choose another name.                                                                                                          |
| `adapter_unknown`                                                                          | The deployment does not install the adapter this connection names. Pausing the connection, pausing a flow that is on, and switching a flow off still work.                                                          |
| `adapter_settings_invalid`                                                                 | The adapter refused a setting. The field is `settings.<key>`, and its message says why.                                                                                                                             |
| `connection_not_found`                                                                     | The id is wrong, or the connection is in a branch outside the caller's scope.                                                                                                                                       |
| `delivery_not_found`                                                                       | The address is wrong, or the delivery is in a branch outside the caller's scope.                                                                                                                                    |
| `delivery_not_open`                                                                        | The delivery is not `error`, `held` or `waiting` any more, or it is in a branch outside the caller's scope ("not found"). Reload the list.                                                                          |
| `connection_changed`                                                                       | Someone saved the connection or its unit mappings, or switched a flow, after it was opened. Reload it and try again.                                                                                                |
| A test answers one failed step, `connection_test`                                          | The adapter failed, or gave no answer within 25 seconds or the connection's own limit when that is shorter. The step's message says which.                                                                          |
| `unit_unknown`                                                                             | The unit is not in our unit list. The refused row is named, `rows.<index>.unit`.                                                                                                                                    |
| `unit_mappings_changed`                                                                    | Someone saved the set after it was opened. Reload it and try again.                                                                                                                                                 |
| A quantity is refused because its unit is not mapped                                       | The branch is connected and the set in force has no mapping for the unit. Add it and save the set.                                                                                                                  |
| `flow_not_supported`                                                                       | The adapter does not list this flow in its capabilities.                                                                                                                                                            |
| `42501` when a unit mapping or an attempt is updated                                       | Both tables are append-only. Save a new version of the set, or a new attempt.                                                                                                                                       |
| `run_open_connection_uidx`                                                                 | The connection has an open run. When its `lease_until` has passed, close that run first.                                                                                                                            |
| `not_routed` for an event                                                                  | Its movement type is in neither table of the design's section 5, or its event name is unknown. Nothing is sent. Add the type to `domain/routing.ts` once the design says where it goes.                             |
| "The receipt names no goods receipt."                                                      | Stock was entered by hand as a receipt, or such a receipt was reversed. The external system cannot take it: ignore the delivery, or post it there and mark it posted.                                               |
| "Goods receipt … was posted by movement …"                                                 | A hand-made receipt names a goods receipt that another movement posted. Ignore the delivery.                                                                                                                        |
| A delivery with status `error` and no record                                               | A master has no code, a goods receipt is not known, or the record does not fit its contract. `error_message` names it. Correct the master data, then retry the delivery.                                            |
| "500 or more outbox events were posted at …"                                               | Intake cannot read past one instant that holds so many events. One posting makes one or two, so look for a job that posts them all in one transaction.                                                              |
| `stock_snapshot_invalid`                                                                   | The stock file has problems. Preview it: each problem names its row, field and value.                                                                                                                               |
| `stock_snapshot_headers_wrong`                                                             | A heading is missing or spelled differently. No row was read.                                                                                                                                                       |
| `stock_snapshot_too_large`                                                                 | The file has more than 20,000 rows. No row was read.                                                                                                                                                                |
| `stock_snapshot_row_repeated`                                                              | The file has this item and location twice, which may differ only in case. Add the rows up before the upload.                                                                                                        |
| `stock_snapshot_row_repeated` after a clean preview                                        | An import or a check found two codes, in the file or here, that differ only in a letter that the database reads as the same, such as a dotted capital I. Correct the code in the file, or rename the location here. |
| `stock_snapshot_taken_in_future`                                                           | The time the stock was read is after the server's clock.                                                                                                                                                            |
| "… cannot be sent, because unit … is not mapped."                                          | The set of unit mappings in force has no row for the unit. Add it, then retry the delivery.                                                                                                                         |
| "… has more decimals than the … the external system takes."                                | The quantity cannot be sent without rounding, and nothing is ever rounded. Correct the document, or ignore the delivery and post it there.                                                                          |
| "It reverses a document that is in the real system, and the connection is in the sandbox." | The sandbox never had the original. Switch the sandbox off, then retry.                                                                                                                                             |
| "The server stopped while it was sending, so the document may have arrived."               | The lease of the delivery ended without an answer. It is looked up in the next round. When it is `held`, look for the document in the external system: retry when it is not there, mark it posted when it is.       |
| "The external system cannot reverse a document from here."                                 | The adapter does not list `reverses`. Reverse the document in the external system, then mark this delivery posted.                                                                                                  |
| "The stock event of this document is no longer there."                                     | The outbox event the delivery came from cannot be read. Ask support: the event was removed, or belongs to another branch.                                                                                           |
| "The document may have arrived, and the external system cannot say. …"                     | The adapter could not look the document up. Look for it in the external system: retry when it is not there, mark it posted when it is.                                                                              |
| "No answer within … seconds."                                                              | The adapter took longer than the adapter timeout of the connection. The delivery is looked up before it is sent again. Raise the timeout when it happens often.                                                     |
| "The document did not arrive. It is sent again."                                           | The last outcome was unknown, and the look-up did not find the document. Nothing to do.                                                                                                                             |
| "The external system has the document, but its reference cannot be stored. …"              | The adapter found it, and answered a number that is too long or is no text. Look the number up there, and mark the delivery posted.                                                                                 |
| `RunTakenError`                                                                            | Another worker sends for the connection, or closed this run after its lease ended. Nothing to do: the next pass goes on.                                                                                            |
| `stock_snapshot_missing`                                                                   | The connection has no stock file yet. Upload one, then run the check.                                                                                                                                               |
| A difference stays "in flight" at every check                                              | The item keeps changing here, or the file is old. Upload a newer file, read while the stock is quiet.                                                                                                               |
| `42501` when a stock file or check is updated                                              | Both are append-only. Upload the file again, or run a new check.                                                                                                                                                    |
| `delivery_not_open`                                                                        | Someone else already retried or closed the document. The queue is read again; pick what is still in it.                                                                                                             |
