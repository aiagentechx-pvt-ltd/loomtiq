# Requirements baseline: what loomtiq must cover

| | |
| --- | --- |
| Use | The baseline for [the inventory design](inventory-design.md) and the apparel edition. It lists the capabilities an apparel manufacturer needs and where each part lands in loomtiq. |

## 1. Back-office capabilities an apparel manufacturer needs

This table lists the capabilities and where each one lands.

| Capability | What it covers | Lands in loomtiq |
| --- | --- | --- |
| Sewing planning | Sewing jobs, final-routing plan, processing jobs, downtime, and cutting: marker, dockets, lay-cut reporting, cut bundles, cut ratio, sub-contract | Apparel cutting and sewing; core production and subcontracting |
| Production tracking | Operation reporting, cut-bundle scanning, data export | Apparel tracking |
| Order management | Orders, manufacturing orders, sale orders, bills of material and style masters | Apparel orders; core master-data and production (BOM) |
| Inventory management | Containers, allocation, picking, disposal, transfers | Core inventory |
| Packing management | Packing, uploads, post-pack rejection | Apparel packing |
| Background jobs | Processing for tracking, inventory, movement, planning, orders, packing, warehouse, HR and inspection | DBOS workflows inside the owning modules |
| Material movement | Get and put life-cycle, goods receipt, gate pass, material requests | Core inventory and shipping |
| Inspection | Inspection, uploads, notifications | Core quality and the apparel pack |
| Warehouse management | Goods receipt notes, uploads, warehouse masters, unit-of-measure master | Core purchasing, inventory and reference |
| Unit management | Units and activity masters | Core org, production and master-data |
| Finished-goods warehouse | Finished-goods containers, racks, locations, carton mapping | Core inventory and shipping |
| HR | Employees, rosters, work hours | Core workforce |
| Supplier system | Suppliers, purchase orders, packing lists | Core purchasing |
| Dispatch | Dispatch sets and containers | Core shipping |
| Quality management | Quality checks, escalations | Core quality |
| Integrations | Inbound integrations and their queue | Core integration and platform connect |
| Sub-contract creation | Creating sub-contract orders | Core subcontracting |

Dashboards and reports become reporting read models.

## 2. Failure modes the new design avoids

| Area | Failure mode | loomtiq |
| --- | --- | --- |
| Data | Schemas that drift apart, and migrations as hand-written SQL that nobody checks | One PostgreSQL schema per module, with forward-only, checksummed migrations |
| Calls | HTTP calls between services share no transaction, so one service creating another's inventory records remotely can fail halfway | Cross-module calls through public functions in one transaction; reactions through outbox events |
| Authentication | No guards or token checks between services, and open queue dashboards | Every request is authenticated and permission-checked; the write path audits every change |
| Tenancy | Company and unit codes travel in request bodies and the database does not enforce them | The tenant comes from the session and the database enforces it with row-level security |
| Errors | Responses carry a success flag and errors are returned instead of thrown, so failures go unnoticed | Typed errors with a stable code |
| CI | Gates that run by hand, or are allowed to fail, let defects through | Every gate blocks the merge |
| Versions | A tag on every push and a package version that is only a label tell support nothing about what a build contains | One semantic version for the repository ([ADR-0007](decisions/0007-versioning-and-release.md)) |

The inventory failure modes are listed in [inventory design §2](inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids).

## 3. What the handheld app needs

| Area | What the floor needs | What loomtiq provides |
| --- | --- | --- |
| Stack | An app on Android handhelds | A native Expo app ([ADR-0005](decisions/0005-native-expo-field-app.md)) |
| Screen groups | The flows: goods receiving and GRN, material receive, inventory receive (cut-bundle transfer, cut and sew), operation reporting, panel and DC bank, cartoning, packing process, metal detector, dry room, audit, disposal, linking, job request, finished-goods job mapping, history, yarn inspection | Those flows, built against the new contracts and prioritised by floor usage |
| Scanning | Zebra DataWedge profile set-up, a scanner input buffer and camera scanning | Hardware support in `platform/mobile-kit` |
| Sign-in | A sign-in that is safe on shared devices, with tokens that are not kept in unencrypted storage | PKCE sign-in, tokens in secure storage, badge and PIN on shared devices |
| Offline | Work that continues on weak Wi-Fi, and scans that are safe to retry | An offline command queue where every command carries a `commandId` ([ADR-0008](decisions/0008-idempotent-commands.md)) |
| Stale work date | A warning when the work date on the device is old, so nobody posts to the wrong day | A warning when the work date is two or more days old, checked on start, every 10 minutes and on return to the foreground |
| Version check | A way to stop an app version that is too old | A minimum app version published by the server per tenant |
| Languages | More than one language on the floor; English first | Decided by the pilot client; see the open questions in the [platform plan](platform-plan.md#10-open-questions-for-the-owner) |
| Release | Builds for each environment | Build profiles on one trunk ([ADR-0007](decisions/0007-versioning-and-release.md)) |
