# integration

Tier `core`. Postgres schema `integration.*`. Nx tags: `tier:core`, `module:integration`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/integration`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

The module sends the stock documents of a branch to the external system that keeps the books. The design is [design/integration-design.md](../../design/integration-design.md). This module has the tables of the setup so far; the tables of the deliveries, the commands and the routes follow.

## Glossary

| Term                | Meaning                                                                                                                                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connection          | The setup of one branch's link to one external system: its adapter, settings, retry waits, sandbox switch and state. One per branch. Table `integration.connection`.                      |
| Adapter             | The code that talks to one kind of external system. It lives outside this module, and a connection names it by its key.                                                                   |
| Flow                | One kind of document sent on a connection, such as goods receipts or transfers. It is on, paused or off, and sends only events posted since it was switched on. Table `integration.flow`. |
| Sandbox switch      | While on, documents go to the adapter's sandbox and nothing reaches the real target.                                                                                                      |
| Unit mapping        | The external system's code for one unit, and the decimals it keeps for it. Insert-only. Table `integration.unit_mapping`.                                                                 |
| Mapping set version | One saved version of all the unit mappings of a connection. `connection.unit_mappings_version` is the one in force; 0 means that none was saved.                                          |
| Outbox event        | The record of a stock change that inventory writes with the posting. Inventory owns it.                                                                                                   |
| Intake              | The step that reads new outbox events and makes a delivery for each one a flow takes. `integration.intake_cursor` keeps how far it has read for a connection.                             |
| Delivery            | The record that one outbox event must reach the external system on one flow.                                                                                                              |
| Stock file          | The external system's stock by item and location, which a person uploads.                                                                                                                 |
| Stock check         | The comparison of the latest stock file with the balances here. It runs daily, and when a person starts it.                                                                               |
| Reconciliation      | The screen where a person uploads a stock file, runs a stock check and reads the result.                                                                                                  |

## Permissions

A role can hold `integration.connection`, `integration.mapping`, `integration.delivery` and `integration.reconciliation`, each with `.view` and `.save`. Two keys are for system callers only and are never offered to a role: `integration.delivery-send.save` (intake and sending) and `integration.stock-check.save` (the daily stock check). The design calls them `integration.delivery.send` and `integration.stock-check.run`, but `send` and `run` are not actions the permission catalogue allows.

## Troubleshooting

| What you see                           | Cause and fix                                                             |
| -------------------------------------- | ------------------------------------------------------------------------- |
| `connection_tenant_branch_uk`          | The branch already has a connection. A branch has one: change it instead. |
| `42501` when a unit mapping is updated | The table is append-only. Save a new version of the set.                  |
