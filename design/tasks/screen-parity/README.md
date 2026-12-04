# Screen parity: the built screens follow the mockups

Drafted by the planner's assistant (4 Dec 2026), revised the same day with the planner's decisions. Every task here is a draft for the tech lead to review before it becomes an issue.

## Goal

The owner compared the built inbound control tower with its mockup (`design/screens/GRN-Inbound.dc.html`) and said the UI "is not even matching". A review compared every built warehouse screen with its mockup and found the same kind of gaps: no card around the table, a plain table header, filters with no visible label, an empty state that says "nothing yet" when a filter caused it, no subtitle, and a shell that is not the shell the mockups draw. This series closes the gaps that need no new data, asks for the contract the rest needs, and names what stays for later.

## The owner's decisions

1. **4 Dec 2026: the default shell is the design's shell.** [ADR-0015, "Amendment, 4 Dec 2026"](../../decisions/0015-shell-layout-config.md). In `defaultLayout` four fields change and nothing else: `nav` C to G, `rail` labels to icons, `topColour` cloud to teal, `railColour` stone to teal. A browser with a stored layout keeps it. The `default` preset changes with it, and `storedBase` pins the old values so stored layouts do not flip (planner, 4 Dec). (Task SP-T01.)
2. **Screens follow the mockups in `design/screens/`.** Where a built screen differs from its mockup, the mockup wins, unless the design says the part is later (see "Later" below). `design/screens/README.md` still says a screen is built from its ready task and `platform/ui/DESIGN.md`, and where they differ the task wins: these tasks are how a mockup becomes the task.

## Gaps, by screen

**A** = buildable now, no new data. **B** = needs a contract first. **C** = later, by design.

### Shell and tables (all screens)

| Gap | Bucket | Task |
| --- | --- | --- |
| Default frame is layout C, light header; mockups draw layout G with teal chrome | A | SP-T01 |
| `--lq-table-header` is documented (`DESIGN.md` lines 211 and 289) and used nowhere; table headers are grey | A | SP-T02 |
| Tables sit bare on the page; the mockups put them in a card with tabs, filters and pager | A | SP-T02 (the card), then each screen task |
| Subtitle under the page title; the host frame takes none | A | SP-T03 (host), then the four routes' keys are set there |

### Inbound control tower (`GRN-Inbound`; code in `core/purchasing/ui`)

| Gap | Bucket | Task / design line |
| --- | --- | --- |
| Card, labelled filters, `no-match` empty state, stage chip tones, column order (subtitle from SP-T03) | A | PUR-T01c |
| Expected stage is blue, should be gray; unloading teal, should be blue | A | PUR-T01c |
| Tiles: expected today, overdue, unloading | B | PUR-T00c + PUR-T07, then PUR-T01d |
| Tile: in review, and in review with discrepancies | later | No goods receipt state maps to `in_review` yet, so nothing would produce the counts. Waits until a review state exists |
| Tabs: Active, Next 7 days, History (several stages and a window relative to the branch business date) | B | PUR-T00c + PUR-T07, then PUR-T01d |
| Search (ASN, PO, supplier, invoice); purchase order column; package count with its word (`purchasing.packageType.<key>`, the key when there is no word); "Receiving started 08:12" (`receivingStartedAt`, not "Arrived"); "late" flag | B | PUR-T00c + PUR-T07, then PUR-T01d |
| Header button "New ASN" | B | **Later task (not written):** a form for `SaveExpectedReceipt`. It needs a UI port and an HTTP method first; the contract and the server command already exist |
| Header button "Upload packing list" | B | **Later task (not written):** a packing-list import contract, then a screen |
| Category filter; inspection column | B | No task yet: the row has no category or inspection link |
| Dock schedule | C | `purchasing-design.md` §9, last paragraph: "dock slots and dock assignment" |
| "In transit" tab; vehicle tracking and ETA | C | same paragraph: "vehicle tracking and ETA" |
| "At gate" and "Awaiting putaway" tiles; gate and put-away stages | C | `purchasing-design.md` §9 and `purchasing-read.ts` line 43: "The gate and put-away stages join when the gate module and put-away tracking feed them" |
| ERP sync column, "ERP posting issues" tile, GIN and GRN chips | C | `purchasing-design.md` §9: "the connector status chips" |
| Weighbridge weights, sampling picks | C | same paragraph |

### Storekeeper home (`INV-Overview`; `core/inventory/ui`)

| Gap | Bucket | Task / design line |
| --- | --- | --- |
| Subtitle | A | SP-T03 |
| Heading with the person's name | later | The name is in the session (`session.menu.user`), but the host frame takes a title key and no variables. A host change, not scheduled |
| Stock by state as a stacked bar | later | Needs a kit component first |
| Task tiles (putaway, picks, transfers, cycle counts), "Next up" table, "Watch out" alerts, scan box | B | No task yet: no read serves them |

### Stock explorer (`INV-Stock`; `core/inventory/ui`)

| Gap | Bucket | Task / design line |
| --- | --- | --- |
| Card, labelled filters, `no-match` empty state (subtitle from SP-T03) | A | INV-T37 |
| Shade column and "Group: item, lot, shade" | later | "Shade" is an industry word, banned in core (rule 8). Needs pack data plus an edition setting that names the attribute to show. The value is a lot attribute (`StockLine.lot.attributes`) |
| Store switch, group by, held-for and age columns, Save view, Export, item-view actions | B | No task yet |

### Inspector worklist (`INS-Worklist`; `core/quality/ui`)

| Gap | Bucket | Task / design line |
| --- | --- | --- |
| Four columns by state with counts (a kanban), cards, labelled filter (subtitle from SP-T03) | A | QA-T09 (`quality-design.md` §10, line 280) |
| Requests with no standard have no column | A | QA-T09: a one-line alert with the count from `countsByState`, no extra read (planner, 4 Dec) |
| Test-type tabs | B | No task yet: the row has `kind`, not a test type |
| My work / Team | B | No task yet: needs the signed-in person's id and a rule |
| Four tiles (due today, overdue, awaiting decision, median turnaround) | B | No task yet: no summary read |
| "Request material" button | B | `CreateInspectionRequest` exists; no web form. No task yet |

## Tasks, in build order, with dependencies

| Order | Task | Where | Depends on | Stop size |
| --- | --- | --- | --- | --- |
| 1 | [SP-T01](SP-T01-default-shell-layout.md) default shell layout | `platform/ui` | nothing | 250 lines |
| 1 | [SP-T02](SP-T02-table-header-and-list-card.md) table header and the plan-table card | `platform/ui` | nothing | 350 lines |
| 1 | [SP-T03](SP-T03-page-subtitles.md) page subtitles from the route registry | `products/loomtiq/apps/web` | nothing. **Runs alone** (edits `registry.ts` and `layout.tsx`) | 150 lines |
| 1 | [PUR-T00c](../purchasing/PUR-T00c-inbound-board-and-summary-contract.md) board and summary contract, **commit 1 of the pull request** | `core/contracts` | Ready: the owner approved the contract on 4 Dec 2026 | 350 lines |
| 1 | [PUR-T07](../purchasing/PUR-T07-inbound-board-backend.md) inbound board backend, **commit 2 of the same pull request** as PUR-T00c, so no placeholder value ever ships | `core/purchasing` | waits for PUR-T00c (same pull request) and the owner's approval | 600 lines |
| 1 | [QA-T09](../inspection/QA-T09-inspector-worklist-kanban.md) inspector worklist kanban | `core/quality/ui` | waits for SP-T03 merged | 500 lines |
| 2 | [PUR-T01c](../purchasing/PUR-T01c-inbound-board-matches-design.md) inbound board matches the design | `core/purchasing/ui` | waits for SP-T02 merged and SP-T03 merged | 400 lines |
| 2 | [INV-T37](../inventory/INV-T37-warehouse-screens-match-design.md) stock explorer matches the design | `core/inventory/ui` | waits for SP-T02 merged and SP-T03 merged | 350 lines |
| 3 | PUR-T01d inbound board tiles, tabs, search and columns (not written yet) | `core/purchasing/ui` | waits for PUR-T00c and PUR-T07 merged (one pull request) and PUR-T01c merged. Also adds the UI port, memory API and HTTP method for the summary, and the `purchasing.packageType.*` keys | to be sized |

How to run them:
- **SP-T03 runs alone.** It is the only task that touches `registry.ts` and `layout.tsx`. PUR-T01c, INV-T37 and QA-T09 no longer touch either file.
- SP-T01 and SP-T02 are independent but both edit `platform/ui/DESIGN.md` (different lines) and both are in `platform/ui`: take them one after the other on one machine.
- PUR-T00c and PUR-T07 are one pull request with two commits; the owner approves the contract first. PUR-T07 also edits the host's `app.module.ts` (the port wiring); keep to the lines it needs.
- One heavy job per machine at a time (AGENTS.md): a gate, an integration run or a build.

## Later (not tasks, with the reason)

The design says these wait for a module or a feature that does not exist, or the planner decided so on 4 Dec 2026:
- The dock schedule, vehicle tracking and ETA, the ERP sync column and its chips, the gate and put-away stages, weighbridge weights and sampling picks (`design/purchasing-design.md` §9, last paragraph; `core/gate`, connectors and put-away tracking are later modules). Supplier-side screens (D27).
- **The "Store stock by state" stacked bar** on the storekeeper home: it needs a kit component first.
- **A shade or chosen-attribute column** on the stock explorer: pack data plus an edition setting that names the attribute.
- **A time-of-day greeting and the person's name in a page title:** a business-date and clock source at the branch, and a host frame that takes title variables.
- **"New ASN" form:** needs a UI port and an HTTP method for `SaveExpectedReceipt` first.
- **"Upload packing list":** needs a packing-list import contract first.
- **A true `arrivedAt`** (when the vehicle arrived): the gate module will add it. Until then the board shows `receivingStartedAt`.
- **Branch time zone and calendar for the business date:** the host's `businessDateOf(branchId)` is `plainDateIn(null, new Date())` (UTC). Making it use the branch's time zone and calendar is a separate platform fix. Known gap; PUR-T07 inherits the host source and does not block on it.
- **The "in review" tile and its discrepancy count:** need a goods receipt review state first.
- **Defect, to be planned as its own task:** the quality worklist returns `isOverdue: false` instead of computing it (`core/quality/application/read-worklist.ts:72`).

"Next 7 days" and every other date window follows rule 4: the server resolves it from the branch's business date (today through today plus 6). The browser clock is never the source (`products/loomtiq/apps/web/src/shell/build-info.ts` notes the web app has none).

=====
