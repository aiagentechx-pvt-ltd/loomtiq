# HOST-3: Web: six pages, routes and navigation entries

| Field | Value |
| --- | --- |
| Module | `products/loomtiq/apps/web` only. **Stated exceptions:** the `nav.*` keys in `platform/ui/src/i18n/en.ts` (and `shell/navigation.ts` only if it keeps a hand list of groups; check first) |
| Goal | The six screens work against the real API: stock explorer, storekeeper home, inbound board, receiving, inspector worklist, disposition. A row on the board opens receiving; a row on the worklist opens the disposition screen |
| Contract | The screens' props and ports (INV-T09/T10, PUR-T01/T01b, QA-T01/QA-T01b), the HTTP clients (INV-T17, PUR-T06, QA-T01b), the merged route permissions |
| Generator | None. The route list is hand-written today in `src/modules/registry.ts` |
| Copy this | `src/modules/master-data/branch-page.tsx` (a lazy page with the session menu and `httpBranchApi`); `src/modules/registry.ts` entries; `src/modules/registry.parity.spec.ts`; the existing specs `src/modules/inventory/*.spec.tsx`, `purchasing/inbound-board.spec.tsx`, `quality/inspector-worklist.spec.tsx` |
| Depends on | HOST-1, INV-T17, PUR-T06, QA-T01b and PUR-T01b merged. **Runs alone** (shared registry) |
| Size | Medium to large: about 450 lines of source (stop at 560). If it passes, move purchasing's two pages to HOST-3b |

**Design decisions**
1. **Pages** (lazy, default export each), under `src/modules/<module>/`: `inventory/stock-page.tsx` (`StockExplorer` with `httpInventoryReadApi()`), `inventory/home-page.tsx` (`StorekeeperHome`), `purchasing/inbound-page.tsx` (`InboundBoard`, `onOpenRow` navigates to `/purchasing/receiving/<expectedReceiptId>` for rows that have one), `purchasing/receiving-page.tsx` (`ReceivingScreen` with `httpPurchasingApi()`, `locations` from `listLocations` filtered to `receiving` and `storage`, `defaultLocationId` the first receiving location, `reasonOptions` a small neutral constant in `purchasing/receiving-reasons.ts` (a stated shortcut: the pack should own it; Q10), `canApprove` from the session menu, `onConfirmed` shows the number and links back to the board), `quality/worklist-page.tsx` (`InspectorWorklist`, row opens `/quality/requests/<id>`), `quality/disposition-page.tsx` (`DispositionScreen`, `canDecide` from the menu).
2. **Routes** in `registry.ts`, each with its permission: stock and home `inventory.stock.view`; board `purchasing.expected-receipt.view`; receiving `purchasing.goods-receipt.save` (path `purchasing/receiving/*`); worklist `quality.request.view`; disposition `quality.disposition.save` (path `quality/requests/*`). `nav: { group, link }` and `title` keys; add the `nav.*` keys to `en.ts` (reuse `nav.purchasing` and `nav.purchasing.receipt` if they fit; check `catalog.spec.ts` for the rules first).
3. The pages use `@loomtiq/ui` only (rule 9); no `antd` import.
4. The clients are created once per page with `useState(() => …)`, as `branch-page.tsx` does.

**Files:** Create the six pages, `purchasing/receiving-reasons.ts`, `src/modules/slice-pages.spec.tsx`. Change `src/modules/registry.ts`, `platform/ui/src/i18n/en.ts`. Don't touch other modules.

**Acceptance criteria and tests** (`HOST-3 TC<n>`)
- **AC1** *Given* the registry, *when* the parity spec runs, *then* every route permission is in the catalogue.
  - **TC1** (unit) `registry.parity.spec.ts` passes with the six new routes; each route's `lazy` import resolves.
- **AC2** *Given* each page, *when* it renders with a fake `fetch`, *then* it shows the screen with real-shaped data.
  - **TC2** (spec) The stock page renders a stock table from a `stock` reply; the home page renders tiles from `stock-summary` and `stock-state-labels` replies; each calls the contract path.
  - **TC3** (spec) The board page lists a row; pressing its number navigates to `/purchasing/receiving/<id>`.
  - **TC4** (spec) The receiving page loads the expected receipt, PO and locations (fake `fetch`), saves a draft and confirms; the confirm path is `/v1/purchasing/goods-receipts/<id>/confirm`; `canApprove` is false without the `approve` grant.
  - **TC5** (spec) The worklist page lists a request; pressing it opens `/quality/requests/<id>`; the disposition page releases and shows "Released".
- **AC3** *Given* a user without a screen's permission, *when* the route opens, *then* access is denied.
  - **TC6** (spec) Each route shows the access-denied page for a menu that lacks its permission (copy an existing registry spec).
- **AC4** Checks.
  - **TC7** (manual) `pnpm exec nx run loomtiq-web:lint`, `:typecheck`, `:test`; clean build of `loomtiq-web`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.
  - **TC8** (manual) With the API, IAM and the seed running (HOST-2 TC10), open the six screens as the demo user and do the whole flow in the browser; report anything that differs from HOST-2 TC5.

**Do (in order):** 1. Confirm the dependencies are merged. 2. Check `catalog.spec.ts` and how `navigation.ts` builds groups. 3. Failing TC1 to TC6. 4. Pages, registry, keys. 5. TC7, TC8.

**Out of scope:** Put-away, PO and item screens, a branch chooser change, offline, printing, a new home widget.
