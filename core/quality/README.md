# quality

Tier `core`. Postgres schema `quality.*`. Nx tags: `tier:core`, `module:quality`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/quality`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

- **Inspection request:** a request to inspect one lot of an item, from a supplier or made by hand. It moves through states: requested, ready, in progress, awaiting decision, decided or cancelled. A request with no standard yet shows as "No standard" and is never hidden.
- **State `ready`:** the state a request is created in. It can be decided from `ready` or `awaiting_decision`; `needs_standard` returns when standards arrive.
- **Standard:** the named, versioned set of checks an item is inspected against.
- **Characteristic:** one thing a standard checks, such as a length or a count of defects.
- **Sampling plan:** how many units of a lot are inspected.
- **Sample unit:** one drum, box, pallet or piece taken for inspection.
- **Verdict:** the result of the checks for a lot: pass or fail.
- **Disposition:** what happens to the lot after the verdict. The slice has two actions, release and reject.
- **Release:** a disposition that lets the lot go on: its held stock becomes available.
- **Reject:** a disposition that blocks the lot, with a reason: its held stock becomes blocked as rejected.
- **Receiving finding:** a package of the request's goods-receipt line whose weight was beyond tolerance when received. Quality stores none; it reads them through an optional host port when asked.
- **Concession:** a decision to use material that failed its standard, which needs a second person's approval.

## Creating a request

`createInspectionRequestCommand({ branchId, companyId, ports })` is a command factory: the host builds it per request with the principal's active branch. It needs `quality.request.save`, checks the item and the supplier through `QualityPorts`, refuses a variant, starts the request `ready` when its stock key sits in a `quality` location (or there is no stock key) and `requested` otherwise (`ports.lookupStockLocationType`, run in the command's transaction), and numbers the request from the `inspection_request` series after validation. One goods receipt line makes one request. The host wires the ports in one file (quality imports no peer module).

## Deciding a request

`decideDispositionCommand({ branchId, companyId, businessDate, ports })` releases or rejects a request that is `ready` or `awaiting_decision`. Release moves the held stock to `available`; reject moves it to `blocked` with reason `rejected`. The stock change runs through `ports.changeStockStatus` as a nested command (id from `deriveCommandId`), so the decision and the stock move commit or fail together. A lot with no stock key is only recorded. Needs `quality.disposition.save`.

The routes are `GET quality/worklist`, `GET quality/requests/:requestId`, `GET quality/requests/:requestId/findings` (both `quality.request.view`; the second answers `{ rows: [] }` for a request with no source line or a host with no `receivingFindings` port) and `POST quality/requests/:requestId/disposition`. The branch is the signed-in user's active branch. The worklist has no due date, standard, inspector or concession in the slice, so those columns are fixed and an inspector filter matches nothing.

## Disposition screen

`DispositionScreen({ api, requestId, canDecide, onDecided })` in `ui/` shows one request and, for a user with `quality.disposition.save`, Release and Reject (Reject asks for a reason). It talks to the `QualityDecisionApi` port: `MemoryQualityApi` for tests and building, `httpQualityApi` for the real routes. A decision uses one command id per intent, reused on a retry.

## Troubleshooting

| Symptom                                                              | Likely cause                                                                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A decision fails with `insufficient_stock` or `disposition_required` | Inventory refused the status change; nothing was stored, so decide again once the stock is right |
| A second request for one goods receipt line is refused               | One line makes one request (unique index on the source line); read the first one                 |
| A tab count differs from the rows below it                           | Counts ignore the tab but follow search, kind and due-by. Clear those filters                    |
