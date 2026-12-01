# QA-T03: The release/reject decision (posts through inventory), the worklist and request reads, and the HTTP layer

| Field | Value |
| --- | --- |
| Module | `core/quality` only |
| Goal | The inspector decides a request: **release** moves the held stock to `available`, **reject** moves it to `blocked` with reason `rejected`, in the same transaction as the decision record. The worklist and the request summary read real data |
| Contract | `decideDispositionSchema`, `dispositionResultSchema`, `qualityDecisionErrors`, `qualityCommandPaths`, `qualityReadPaths` (with `request`), `worklistQuerySchema`, `worklistPageSchema`, `worklistRowSchema`. ADR-0026 decision 2 and 8 and owner's answer Q1; design 4.6 and 4.7 trimmed to release and reject |
| Generator | None. No table change |
| Copy this | `core/quality/application/create-request.ts` (QA-T02); `core/purchasing/application/goods-receipt-confirm.ts` (PUR-T04: a command that calls a port with `executeNested` and a derived id); `core/purchasing/api/*` (PUR-T05: controller, module, request, filter) |
| Depends on | QA-T02 merged, WRT-T04 merged, DEMO-C1 |
| Size | Large: about 520 lines of source. **Stop rule: if it passes 580, stop and tell the planner.** The split point is the controller and module (they move to QA-T03b) |

**Design decisions**
1. **`decideDispositionCommand({ branchId, companyId, ports })`** (module `quality`, name `decide_disposition`, key `quality.disposition.save`):
   1. Load the request; its version must equal `expectedRequestVersion` (`WRITE-003`); its state must be `ready` or `awaiting_decision` (else `requestNotReady`).
   2. `dispositionId = uuidv7()`.
   3. If the request has a `stock_key_id`: call `ports.changeStockStatus({ executeNested, branchId, command })` with `commandId: deriveCommandId(input.commandId, 'change-status')`, the request's business date as today's date from the stamp, `reasonCode` `quality_release` or `quality_reject`, `dispositionId`, and one line `{ stockKeyId, quantity: { value, unit } of the lot, toStatus, toStatusReason }`. Release gives `available` and `toStatusReason` null; reject gives `blocked` and `rejected`. The disposition state is `posted` and `movement_id` is the result's.
   4. With no stock key (inventory off) the state is `recorded` and `movement_id` null.
   5. Insert the disposition (`decided_by_name` is `actor.label`), set the request `decided` (version bump). Result `dispositionResultSchema`.
   6. An error from the inventory command (for example `insufficient_stock`, `disposition_required`, `AUTH-005`) propagates, so the request stays `ready` and no disposition is stored.
2. **Business date.** `businessDate` is the date part of `session.stamp.at` in UTC unless the factory is given one. Q14: the host passes the branch's business date from `orgBusinessToday`. Add `businessDate` to the options (`{ branchId, companyId, businessDate, ports }`).
3. **Reads:**
   - `readWorklist(reader, query)`: rows from `inspection_request` in the branch with `state`, `kind`, `dueTo` filters and a `search` over request number and lot code; paged by id cursor; `countsByState` for all seven states following every filter except `state`; item and supplier `namedRef` from the ports; `isOverdue` false (a request has no due date in the slice), `concessionAsked` false, `standard` null, `inspector` null, `variant` null.
   - `readRequest(reader, requestId)`: one `worklistRowSchema` row (404 if unknown). The disposition screen reads it.
4. **Routes** (controller `quality`): `GET worklist` and `GET requests/:requestId` (`quality.request.view`); `POST requests/:requestId/disposition` (`quality.disposition.save`). The URL id must equal the body's `requestId`. Branch from `activeBranchId`; company from `ports.companyOfBranch`.
5. **Permissions** added: `dispositionSave` (menu `disposition`, group `transaction`). Registered in `permissions`.
6. **Copy** the module, request, deps, tokens and filter files as in PUR-T05 (if jscpd flags them, stop and tell the planner). Delete the stub controller.

**Files:** Create `application/decide-disposition.ts`, `application/read-worklist.ts`, `application/read-request.ts`, `infra/disposition-repository.ts`, `infra/worklist-queries.ts`, `api/deps.ts`, `api/tokens.ts`, `api/request.ts`, `api/write-error.filter.ts`, `tests/route-permissions.spec.ts`, `tests/integration/decide-disposition.integration.spec.ts`, `tests/integration/worklist.integration.spec.ts`. Change `api/quality.controller.ts`, `api/quality.module.ts`, `api/index.ts`, `application/ports.ts`, `application/options.ts`, `domain/permissions.ts`, `tests/permissions.spec.ts`, `index.ts`, `README.md`, `AGENTS.md`.

**Acceptance criteria and tests** (`QA-T03 TC<n>`; the stock port is a fake that calls a fixture inner command)
- **AC1** *Given* a request on hold, *when* it is released, *then* inventory is asked to make the stock available.
  - **TC1** (integration) The port is called once with `toStatus` `available`, `toStatusReason` null, the lot quantity and unit, the request's stock key, the disposition id and a derived command id; the request is `decided` (version 2); a disposition row has state `posted` and the movement id.
  - **TC2** (integration) Reject without a reason is refused by the contract; reject with a reason calls the port with `blocked` and `rejected` and stores the reason.
- **AC2** *Given* a refusal by inventory, *when* a decision runs, *then* nothing is stored.
  - **TC3** (integration) The port throws: the request stays `ready` at version 1 and no disposition or receipt exists; a retry with the same ids then succeeds once.
  - **TC4** (integration) A request already `decided` or `cancelled` is `request_not_ready`; a stale version is `WRITE-003`; a caller without `quality.disposition.save` gets `AUTH-005`.
- **AC3** *Given* a request with no stock key, *when* it is decided, *then* it is only recorded.
  - **TC5** (integration) The port is not called; the disposition state is `recorded`, `movement_id` null; the request is `decided`.
- **AC4** *Given* a retry, *when* the same decision runs, *then* it is decided once.
  - **TC6** (integration) The same id and body returns the same result and calls the port once; a changed body is `idempotency_conflict`.
- **AC5** *Given* requests, *when* the worklist is read, *then* it follows the filters.
  - **TC7** (integration) Rows for three requests pass `worklistPageSchema`; the `state` filter narrows rows but not `countsByState`'s other states; search by number and by lot code; paging with page size 1 walks all rows once; a request of another branch is not visible.
  - **TC8** (integration) `readRequest` returns one row; unknown id is 404.
- **AC6** *Given* the HTTP routes, *when* they are called, *then* permissions and the branch apply.
  - **TC9** (unit) Every route has `@RequirePermission` and each key is in `permissions`.
  - **TC10** (integration) Through the controller class with a fake principal: decide works with a fake port; the URL and body ids must match; no active branch is `AUTH-006`.
- **AC7** Checks.
  - **TC11** (manual) The same commands as QA-T02 TC10 for `core-quality`, plus the clean build.

**Do (in order):** 1. Confirm QA-T02 and WRT-T04 are merged. 2. Failing TC9, then TC1 to TC8, TC10. 3. Repository, decide command, reads, controller, module. 4. TC11, README, AGENTS.

**Out of scope:** Hold, rework, use as is, approval, concession, results, standards, a draft disposition, cancel, mark ready, the HTTP client and screen (QA-T01b), registering the module (HOST-1). The scorecard and events.
