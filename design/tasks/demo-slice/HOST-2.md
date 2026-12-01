# HOST-2: Demo seed and reset, and the end-to-end test

| Field | Value |
| --- | --- |
| Module | `products/loomtiq/apps/api` only. **Stated exception:** two script lines in the root `package.json` (`demo:seed`, `demo:reset`; shared hand-edited file) |
| Goal | One command prepares the demo tenant: organisation, company, branch, standard units, locations, items, a supplier, two submitted expected receipts against two confirmed purchase orders. An end-to-end test drives the whole demo flow through HTTP and proves it posts to the real ledger |
| Contract | The merged routes and commands. Rule 2: the seed writes only through module commands and functions |
| Generator | None |
| Copy this | `src/system/backfill-plan-allocations.ts` (the script shape: args, `loadDotEnv`, `createPool`, IAM organisation ids); `src/integration/working-context.integration.spec.ts` and `settings.integration.spec.ts` (an app with a test issuer and a user holding specific keys); `core/org/index.ts` (`createOrganisation`, `createCompany`, `createBranch`); `platform/numbering/README.md` (`saveSeries`) |
| Depends on | HOST-1 merged |
| Size | Medium to large: about 480 lines of source (stop at 580). Sample data is about 100 of those |

**Reset order** (document it in the app README):
1. `pnpm db:reset:native` (drops and recreates **both** the app and the IAM databases), then `pnpm db:migrate`.
2. Start IAM (`pnpm serve:iam`); it creates the demo login from `IAM_SEED_*`.
3. Start the API (`pnpm serve:api`) and sign in once as the demo user. In development the first user becomes the bootstrap owner with every grantable key, topped up at each sign-in.
4. Run `pnpm demo:seed`.
5. Sign in again (or reload); the branch is now there.

**Design decisions**
1. **Who the seed acts as.** The seed reads the signed-in demo user's **real grants** through `@loomtiq/access` and builds the write context from them (tenant id is the IAM organisation id; the actor is that user; the scope is corporate, as the owner's assignment is). It never builds a session nobody signed in to. **It stops, naming each, if a needed key is missing.** If `@loomtiq/access` exports no way to read a user's keys, stop and tell the planner (Q4).
2. **Needed keys:** `master-data.organisation.save`, `master-data.company.save`, `master-data.branch.save`, `master-data.item.save`, `master-data.party.save`, `inventory.location.save`, `inventory.tracking-policy.save`, `purchasing.purchase-order.save` and `.approve`, `purchasing.expected-receipt.save` and `.edit`.
3. **Org first.** Use `createOrganisation`, `createCompany` and `createBranch` from `@loomtiq/org` (the branch needs the site ledger port; reuse the app's `siteLedger`). Read what each needs before coding; if more than one unknown appears, stop and tell the planner (the fallback is `@loomtiq/testing`'s `applyOrgSeed` rows, flagged as such).
4. **Order of seeding:** `loadStandardUnits` (reference), the four number series with `saveSeries` (`purchase_order`, `expected_receipt`, `goods_receipt`, `inspection_request`; templates with no branch token; company-wide, no fiscal year), locations, items through `createItem` (so the listener fills inventory's copies; units by `listUnits`), tracking policies, the supplier through `createParty`, the two POs through the command factories, then the expected receipts. **Every PO line is ordered in its item's base unit**, because the posting passes no item conversions.
5. **Sample data** (apparel-flavoured names are allowed here only; one table in `src/demo/seed-data.ts`): 5 items, **two requiring inspection** (a woven fabric in `MTR` and a thread in `PCS`), three that do not (buttons, a zip, a label, `PCS`); a receiving location `RCV-01` and a storage location `STO-A1`; one supplier in Bangladesh, prices in `BDT`; two POs with two or three lines each. Dates and amounts are plain strings.
6. **Idempotent per reset.** The script refuses to run when the tenant already has items (message: run the reset order). It does not delete.
7. **CLI:** `src/demo/seed-cli.ts` parses `--org-slug` (default from `IAM_SEED_ORG_SLUG`) and `--yes`, prints the target database with the password masked (copy `describeTarget`), and the ids of the documents it made.
8. **Pnpm targets:** `demo:seed` runs the CLI; `demo:reset` runs `db:reset:native` and `db:migrate` and prints the remaining steps (it cannot start IAM or sign in for you).

**Files:** Create `src/demo/seed.ts`, `src/demo/seed-data.ts`, `src/demo/seed-cli.ts`, `src/demo/grants.ts`, `src/integration/demo-flow.integration.spec.ts`, `src/demo/seed.spec.ts`. Change `project.json` (a `demo-seed` target), `README.md` of the app (the reset order, plain), the root `package.json` (two script lines). Don't touch module code.

**Acceptance criteria and tests** (`HOST-2 TC<n>`)
- **AC1** *Given* a fresh tenant and a signed-in demo user, *when* the seed runs, *then* the data exists.
  - **TC1** (integration) After `seedDemo`, through the modules' reads: one branch; 5 items (two with the inspection flag); 2 locations; one supplier; two confirmed POs; two submitted expected receipts; inventory has 5 item copies.
  - **TC2** (unit) The sample data passes the contracts (`createItemSchema`, `createPartySchema`, `savePurchaseOrderSchema`, `saveExpectedReceiptSchema`) and every PO line unit equals its item's base unit.
- **AC2** *Given* missing grants, *when* the seed runs, *then* it stops.
  - **TC3** (unit) With a grant set missing one needed key, the seed throws an error naming the key and writes nothing.
  - **TC4** (integration) A second run on a seeded tenant refuses with the reset message and changes nothing.
- **AC3 (end to end)** *Given* the seeded demo, *when* the flow runs over HTTP, *then* the receipt, the hold, the inspection and the release or reject all post to the real ledger.
  - **TC5** (integration) With a user holding the needed keys (copy how `settings.integration.spec.ts` gets one):
    1. `GET /v1/purchasing/inbound-board` lists the expected receipts at stage `expected`.
    2. Open one: `GET /v1/purchasing/expected-receipts/{id}` and the PO detail.
    3. `POST /v1/purchasing/goods-receipts` (counts equal the expected quantities, target `RCV-01`), then `POST .../confirm`. The GRN is `confirmed` with a number and a movement id.
    4. `GET /v1/inventory/stock`: the fabric line is `quality_hold`, state `qc_pending`, quantity exact with its unit; the buttons line is `available`, state `received`; the supplier key is not listed.
    5. `GET /v1/quality/worklist`: one request per inspection line, state `ready`, with the lot code and quantity.
    6. `POST /v1/quality/requests/{id}/disposition` release: `GET /v1/inventory/stock` shows that line `available`; `GET /v1/inventory/ledger?stockKeyId=…` shows the receipt row and the status-change row; the request is `decided`.
    7. The second inspection line is rejected with a reason: the stock is `blocked` with reason `rejected` and the state label "Rejected".
  - **TC6** (integration) After TC5, for every stock key the ledger quantity in minus out equals the balance, and per item the sum over all keys is zero.
  - **TC7** (integration) Re-sending the confirm and the release with the same command ids changes nothing and returns the same results.
  - **TC8** (integration) A clerk holding `inventory.receipt.save` and `quality.request.save` but not `inventory.status-change.save` can confirm a GRN, and the same user cannot release an inspection (`AUTH-005`, nothing stored). (This proves the nested permission rule.)
- **AC4** Checks.
  - **TC9** (manual) `pnpm exec nx run loomtiq-api:lint`, `:typecheck`, `:test`; `pnpm db:setup:native`, then `pnpm exec nx run loomtiq-api:integration-test --skip-nx-cache`; clean build of `loomtiq-api`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`. No word check here: sample names may use apparel words in `seed-data.ts`; the other new files must not (check by eye).
  - **TC10** (manual) The reset order on a real machine: `pnpm db:reset:native`, `pnpm db:migrate`, `pnpm serve:iam`, `pnpm serve:api`, sign in, `pnpm demo:seed`, sign in again, open the six screens (HOST-3).

**Do (in order):** 1. Confirm HOST-1 is merged. 2. Read `createBranch`'s needs, `@loomtiq/access`'s grant reader and `saveSeries`; stop if unknown. 3. Failing TC2, TC3, then TC1, TC4 to TC8. 4. Seed, data, CLI, scripts. 5. TC9, TC10, README.

**Out of scope:** Put-away, lots, handling units, reversals, standards, a PO screen, supplier or item screens, a second branch, resetting by deletion, any change to a module.
