# Warehouse UI design: what it holds and when each part can be built

The owner approved a screen design for the apparel warehouse on 25 Nov 2026. This file maps every screen to the loomtiq module that will own it, says what blocks it, and lists the decisions the owner must take before any screen becomes a task.

**Status:** planning. Inventory comes first (D7, 25 Nov). No screen task is ready yet. Decisions D6–D9 are recorded in this file.

## 1. What the design covers

44 screens on 8 pages (the sign-in page was added later on 25 Nov). Each desktop screen is also drawn for a tablet in landscape (1194 × 834) and in portrait (834 × 1194).

| Page | Screens |
| --- | --- |
| Sign in and access | Sign in (SSO or password; states default, wrong password, locked), two-step check, choose plant, floor-device badge sign-in |
| 0. Overview | Flow map and personas, executive dashboard, the shared status and UI rules |
| 1. Supplier portal and gate passes | Supplier home and order acceptance, packing list, vehicle loading, dispatch gate pass, factory gate pass register |
| 2. Goods receipt | Inbound control tower, gate entry, receiving, discrepancy and confirm, put-away, inbound dashboard |
| 3. Inspection | Inspector worklist, four-point capture, lot result and disposition, standards and sampling plans, supplier quality scorecard |
| 4. Inventory | Storekeeper home, stock explorer, movement hub, allocation board, stock health dashboard |
| 5. Connectors | Connector hub, connection setup, field mapping, sync runs and errors, reconciliation, shipment tracking |
| 6. Floor app | Handheld: home, gate pass inbox and approval, camera scan, RFID sweep, supplier loading, receive, put-away, stock lookup. Tablet: four-point capture |

The screens are static pictures: they have no working logic, and their numbers are sample data.

## 2. Where each screen lands, and what blocks it

Tiers follow [ADR-0002](../../decisions/0002-tiers-platform-core-editions.md). "Blocked" means the screen needs a module, a contract or an app that doesn't exist yet. [AGENTS.md](../../../AGENTS.md) allows a task only when its contract is merged.

| Screens | Owner | Blocked by |
| --- | --- | --- |
| Sign in (AUTH-01): layout, brand panel, password, wrong-password and locked states, keep me signed in | `platform/iam` sign-in page ([T01](../sign-in/T01-sign-in-page-redesign.md)) | Approved (D10, 25 Nov), task [T01](../sign-in/T01-sign-in-page-redesign.md). The brand panel's industry, country, ERP and client text must come from configuration, never from `platform/iam` (rule 8) |
| Sign in: "Continue with company SSO" | `platform/iam` | [ADR-0010](../../decisions/0010-enterprise-identity.md) is proposed, with a spike first |
| Sign in: language picker, forgot password, email as well as employee code | `platform/iam` | Not in the page today. Each is new behaviour, so each is its own task with a contract |
| Two-step check (AUTH-02): authenticator code, text message, backup codes, trusted browser | `platform/iam` | `platform/iam` has no two-step sign-in today. It needs an ADR (which methods, recovery, per-tenant policy) |
| Choose plant (AUTH-03) | Web app session (the branch step) | The product already has a branch step and a choose-branch page; this screen restyles it. The plant cards' numbers (sync errors, vehicles, GRNs) need the connector and receipt modules |
| Floor badge sign-in (AUTH-04) | `apps/mobile` and `platform/iam` | The floor app ([ADR-0005](../../decisions/0005-native-expo-field-app.md)); badge and PIN are designed in [ADR-0023](../../decisions/0023-shared-device-sign-in.md). Planned in [floor](../floor/README.md) |
| App shell: icon rail, fly-out module panels with Keep open, top bar (plant switcher, search, notifications, account); added to every screen on 25 Nov | `platform/ui` shell, as a navigation layout | Task [T02](../shell/T02-app-shell-rail-and-flyout.md). The shell already has all navigation layouts, the modules launcher and pins |
| Status and UI rules: status tags, chart tones, touch sizes, layout that follows the container's width | `platform/ui` | Decisions D6 and D8; the theme and shell files are shared with [T02](../shell/T02-app-shell-rail-and-flyout.md) and [T03](../shell/T03-adopt-design-theme.md) |
| Shared parts: KPI tile, filter bar, detail side panel, stepper and flow lane, approval chain, bin grid | `platform/ui` | D6; the shell's home widgets and alerts exist, so reuse those first |
| Inventory: storekeeper home, stock explorer, movement hub, allocation board | `core/inventory` | Inventory milestones M0 and M1 ([inventory design §14](../../inventory-design.md#14-delivery-milestones)); allocation needs reservations (§6.12); D8 |
| Goods receipt: control tower, gate entry, receiving, discrepancy, put-away | `core/purchasing` (expected receipts, receipt confirmation) and `core/inventory` (receipt and put-away movements) | Inventory M1; a purchasing module design; dock booking and weighbridge are new needs |
| Inspection: worklist, standards, disposition | `core/quality` (requests, sampling plans, dispositions) | A quality module design; inventory M1 for status changes |
| Four-point capture, shade groups, fabric tests | Apparel edition module, tagged `industry:apparel` | `core/quality`; the floor app for the tablet version |
| Connectors: hub, setup, runs, reconciliation, mapping | `core/integration`: one ERP-neutral record shape per document, two-way sync (inward changes; outward outbox, in order per record, never posted twice), per-ERP mappings, runs, error queue, reconciliation, one ERP per unit | An integration module design (ADR). The design's own rule fits loomtiq: "adding an ERP adds a column, not new screens" |
| ERP adapters: one per ERP the client runs (browser automation first where an ERP has no API), plus generic REST, SOAP, SFTP and database adapters | One adapter module each, outside core | The integration module. Which adapters the first client needs is D9 |
| Shipment tracking (GPS and courier) | `core/integration` plus `core/purchasing` | As above |
| Supplier portal: home, packing list, loading, dispatch gate pass | A supplier-facing app or area | Signing in for **supplier users**: decided in [ADR-0031](../../decisions/0031-supplier-portal.md). They are logins in the client's organisation, and the database limits each to its own supplier |
| Gate pass register, gate entry | `core/shipping` or a new gate module | Module decision; 2-level approval rules |
| Dashboards: executive, inbound, quality, stock health | `core/reporting` (read models) | The modules they read from |
| Handheld and tablet screens | `products/loomtiq/apps/mobile` ([ADR-0005](../../decisions/0005-native-expo-field-app.md)) | The Expo app doesn't exist yet; the offline queue and scan handling are new work |

**Buildable once the decisions are made:** only the first two rows, which are `platform/ui` parts with stories and no backend. Each later row becomes tasks when its module's contract is written, with the screen as the UI target.

## 3. Where the design disagrees with loomtiq today

### 3.1 The look (decision D6: adopt the design's look, 25 Nov; task [T03](../shell/T03-adopt-design-theme.md))

| | The design | loomtiq's UI kit ([platform/ui/DESIGN.md](../../../platform/ui/DESIGN.md)) |
| --- | --- | --- |
| Font | Nunito, headings at weight 800 | Inter, weights 400 and 600 only |
| Colours | Its own values: primary `#2580a5`, navigation `#034f63`, table head `#00789b`, page `#f3f5f7` | Every value lives in `palette.ts`; screens use tokens only |
| Radius | 6 for controls, 8 for cards | From the theme |
| Status | One colour per meaning, always with a word | The same principle: "colour organises, words decide" |

The design says it is built on "the current antd 6 theme". That is not loomtiq's theme.

### 3.2 Stock states (decision D8: approved 25 Nov, the mapping below)

The design adds an explicit stock state to every roll or box. loomtiq's [inventory design §6.9](../../inventory-design.md#69-inventory-status) fixes four statuses and handles the rest with other concepts:

| Design word | loomtiq concept |
| --- | --- |
| Received | A receipt movement into a `receiving` location |
| QC pending | Status `quality_hold`, reason `awaiting_qc` (from the pack) |
| QC hold | Status `quality_hold` with another reason |
| Quarantine | A `quality` location, or status `blocked` |
| Rejected | Status `blocked` or `damaged` with a reason; then a return or scrap movement |
| Available | Status `available` |
| Allocated, Reserved | Not a status: a reservation or allocation (§6.12) |
| Issued | Not a status: an issue movement to `consumption` |
| Package, container, roll, box, bale, cone, pallet | A handling unit with a type from the pack (§6.7). Roll, box, bale and cone are HU types; a pallet is a parent HU |

The screens can still show the design's words. They come from the apparel pack's labels, mapped onto the core model. The core model stays as written unless the owner and the CTO office change it by ADR.

### 3.3 Names (decision D9)

- **Product name: done.** The screen design uses the product name loomtiq. It writes it "Loomtiq"; screens use the product's own spelling, "loomtiq", from the translation catalogue.
- **ERP names.** The connector screens name several ERPs as adapters. Decided (D9, 25 Nov): an ERP's name appears only in its own adapter module and its labels, never in platform or core code or in these documents (rule 8).
- **Client name.** The sign-in and plant screens name the client's group and its subdomain. In code these come from tenant configuration, never from text in the code.
- The sample suppliers, buyers and units are invented. Fixtures use neutral names.

## 4. What each screen holds

Each screen task states the fields, actions, states and backend needs of its own screens in its issue, so a task never depends on reading the screen design.
