# loomtiq API

NestJS host that wires the product modules.

## First install

After IAM's `provision-first-owner` has created the first login (see the IAM README):

1. Set `ACCESS_BOOTSTRAP_OWNER=true` on the API for one sign-in. Development always bootstraps; production needs this flag.
2. Sign in as that first login and complete the temporary-password change. Access grants the owner role only while the tenant has exactly one user and that user has no role.
3. Remove `ACCESS_BOOTSTRAP_OWNER` (or set it to `false`). Leave it on and a mistaken second bootstrap is still refused by the one-user-no-role rule, but the flag should not stay in production.

## Demo seed and reset

Prepares one demo tenant for the receiving → inspection flow.

1. `pnpm demo:reset` (or `pnpm db:reset:native` then `pnpm db:migrate`). This drops and recreates both the app and the IAM databases, then migrates.
2. Start IAM: `pnpm serve:iam`. It creates the demo login from `IAM_SEED_*`.
3. Start the API: `pnpm serve:api`. Sign in once as the demo user. In development the first user becomes the bootstrap owner with every grantable key.
4. Run `pnpm demo:seed -- --yes` (or `pnpm demo:seed` and confirm). The seed finds that owner; pass `--tenant-id` and `--user-id` to override. It refuses when the tenant already has items. It makes three suppliers and six confirmed purchase orders. Four have expected receipts still to come, arriving today or tomorrow at the demo branch. One, for the second supplier, has open lines and no expected receipt. The last is received by the seed (see [Fabric in rolls](#fabric-in-rolls)). The dates count from the day the seed runs, at the branch's time zone, and are written once. It puts opening stock in Store A1 (120 m of woven fabric, 600 buttons, 100 zips) and in Store B1 (400 care labels), gives the places their zone and capacity (Store A1 and Store B1 are `general`, the quarantine bay is `quarantine`, with 40, 20 and 10 handling units of room), so a put-away of held stock into a store is refused with `place_zone_mismatch`, registers a `CNT-{seq:5}` number series, and raises two open material requests for the cutting floor (`PRD-01`): `MR-00001` for `CO-1001`, needed tomorrow, which the stock covers, and `MR-00002` for `CO-1002`, needed in three days, which is short (zips) or waiting on inbound (thread). It also makes six working roles (receiving clerk, quality inspector, storekeeper, gate guard, buyer, store in-charge), each with only the permissions its step needs: the store in-charge allocates, the storekeeper issues, and the two store roles split stock-count duties (count versus open and post). The storekeeper reads place rules; the store in-charge also saves them (`inventory.place-rule.save`, which the seeding user needs too). It makes no users and no passwords: add people on the Users screen and give them a role. The point limits are one setting for the whole tenant, so assign the quality inspector as Corporate to show the Point limits screen with that sign-in. The seed does not open a stock count. `src/demo/sample-purchase-orders.csv` is a purchase-order file for the buyer to upload: its suppliers and item codes are the seeded ones. The seeding user needs the key that saves roles (`access.roles.save`).
5. Sign in again (or reload); the branch is now there.

`pnpm demo:reset` cannot start IAM or sign in for you; it prints the remaining steps. A tenant seeded before the request and allocation demo has none of this stock, these requests or the store in-charge role, and the seed refuses it: run `pnpm demo:reset` and seed again.

### Fabric in rolls

`FAB-TWL-01` (cotton twill) is inspected and kept in handling units. The seed makes two deliveries of three 91 m rolls:

- **Received by the seed** into the inspection area (`INS-01`). It waits as one request in **Inspection → Worklist**, so the web app alone can show a 4-point inspection and a partial release.
- **Still expected** (vehicle `DHAKA-METRO-TA-1104`, rolls `TWL-ROLL-1` to `TWL-ROLL-3`). Receive it in the field app: the web app does not record rolls on a receipt.

The seeding user also needs the keys that receive: `purchasing.goods-receipt.save`, `inventory.receipt.save` and `quality.request.save`.

## Logs

The API writes JSON logs to stdout, one line per response with `request_id`, `tenant_id`, `user_id`, `method`, `path` (no query string), `status` and `duration_ms`. Every response has an `X-Request-Id` header: send one (8 to 128 letters, digits, `.`, `_` or `-`) to follow your own request, otherwise the API makes one. Quote it when reporting a problem and search the logs for `request_id`.

## Supplier portal

`src/modules/supplier-directory.ts` gives access its `SupplierDirectory` over master data's party reads (role `supplier` only), and `AccessModule.register` passes `supplierPortal` with purchasing's `supplierPortalRouteKeys` and `supplierRoleKeys`. The demo seed makes the role `supplier-dispatch` (exactly `supplierRoleKeys`) and no people. Invite the demo supplier user on the Invite supplier user page as `SUP-BG-02.dispatch`, for supplier `SUP-BG-02` at the demo branch (`SUP-BG-02` has an open order, which the invite page's supplier list needs). A tenant with no plan row has every feature on; one with a plan row needs the `portals` feature for supplier users to sign in.

The portal's address rate limit counts `request.ip` under `TRUSTED_PROXY_HOPS`. The API refuses to start without it. Set `0` only when nothing is in front of the API; behind a load balancer set the number of hops, or every supplier shares one address bucket (see `core/access/AGENTS.md` and `.env.example`).

## Environment

| Variable                         | Default | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_POOL_MAX`              | `10`    | Most connections the main pool opens in one replica, a whole number from 1 to 100. A bad value stops start-up and names the variable.                                                                                                                                                                                                                                                                                    |
| `BACKGROUND_WORKERS`             | `on`    | `off` on an extra replica: the employment-exit and sign-in event workers do not start there. Run them on one replica only.                                                                                                                                                                                                                                                                                               |
| `RECEIPT_RETENTION_DAYS`         | `90`    | Command receipts older than this many days are deleted, except those of purchase order imports and of saving or submitting an expected receipt (by import or by hand): the same document can arrive again at any time. A retry older than that runs its command again instead of replaying (ADR-0008). A whole number, at least 8: the web app offers a kept command again for 7 days.                                                                                         |
| `RECEIPT_PRUNE_INTERVAL_MINUTES` | `360`   | Minutes between prune passes (6 hours), from 60 to 10080 (a week). `0` starts no prune timer. Runs only where `BACKGROUND_WORKERS` is not `off`.                                                                                                                                                                                                                                                                         |
| `RECEIPT_PRUNE_MAX_PER_TENANT`   | `1000`  | Most receipts one pass deletes for one tenant, from 100 to 10000. The next pass continues. A log warning names a tenant that reached the limit: raise this, or prune more often, when it appears on every pass.                                                                                                                                                                                                          |
| `PRINT_ALLOWED_NETWORKS`         | empty   | Comma-separated IPv4 ranges the label printers sit in, such as `192.168.10.0/24,10.20.0.0/16` (ADR-0033 D3). Empty: printing is off, and a printer save or a print answers `printing_not_configured`. A bad entry stops start-up and is named by its place in the list (never echoed), as is a range wider than a /8. Loopback, link-local (`169.254/16`), `0/8` and addresses from 224 up are refused even when listed. |
| `OTEL_EXPORTER_OTLP_ENDPOINT`    | empty   | Address of the trace collector. Empty: tracing is off. A bad address stops start-up (see [Traces](#traces)).                                                                                                                                                                                                                                                                                                             |

The workers read the tenant lists (IAM's organisations, and those with a user) at most once every 5 minutes (`TENANT_LIST_REFRESH_MS`). A tenant that signs its first user in is picked up within that time.

## Traces

Set `OTEL_EXPORTER_OTLP_ENDPOINT` to the address of an OpenTelemetry collector, such as `http://localhost:4318`, and the API sends its traces there (OTLP over HTTP). Empty, the default: tracing is off, nothing is patched and nothing is sent.

- **What a trace shows:** the request, named after its route (`GET /v1/master-data/organisation/branches/:code`), its database queries, the waits for a connection, and its calls to IAM. The trace goes on from the caller's `traceparent` header, and calls to IAM carry it further. No other service gets the header.
- **What is left out:** query parameter values, error texts (PostgreSQL repeats a refused value in its message), the path and the query string of a request (a path can hold an employee code), and the address and browser of the device. `src/observability/span-privacy.ts` and `tracing.ts` do this. To find the path of a trace, search the log for its `trace_id`.
- **What has no trace:** the health checks and the background workers.
- **Logs:** each line written during a request has its `trace_id` and `span_id`.
- **How many:** every request, unless the caller's `traceparent` says that its trace is not recorded.
- `OTEL_RESOURCE_ATTRIBUTES` adds attributes, such as `deployment.environment.name=staging`. `OTEL_EXPORTER_OTLP_HEADERS` adds headers for the collector. The traces go to `OTEL_EXPORTER_OTLP_ENDPOINT` only: `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` and `OTEL_TRACES_SAMPLER` do nothing.

`src/observability/start-tracing.ts` stays the first import of `main.ts`: `http` and `pg` are patched while they are loaded, so a package loaded before it has no spans.

## Body limits

`src/body-limit.ts` accepts JSON up to 2 MB under `/v1/`, which holds a receipt of 2,000 packages with lots, weights and attributes. A larger command is refused with `command_too_large` (413) before the sign-in is checked. Every other route, so each one that needs no sign-in, keeps the framework's 100 KB. File uploads have limits of their own. Never lower the limit: see the note in the file.

A proxy in front of the API must accept 2 MB as well, or it refuses the command first and the screen can only say that the result is not known.

## Label printing

`src/modules/labelling-ports.ts` gives `@loomtiq/labelling` its ports: label subjects from inventory (`describeHandlingUnits`, `readLocationsByIds`) and purchasing (`readDeclaredPackageSubjects`), the guarded sender of `@loomtiq/print`, new pallet codes from the company's `pallet` number series (`allocateBlock`), and the pack's label layouts and reprint reasons (`packs/industry/apparel/labelling`). `AppModuleOptions.printerSender` lets a test pass a fake sender.

**Deployment precondition (ADR-0033 D1, D9, Q1):** the API must have a network route to each printer's TCP port 9100, on the premises or by a site VPN, and `PRINT_ALLOWED_NETWORKS` must list the printers' ranges. Without a route a print answers `printer_unreachable`; a relay is a separate decision and is not built. The company needs a number series with document type `pallet` (the demo seed makes `PAL-{seq:6}`); without it new pallet labels refuse with `series_not_found`.

## Troubleshooting

| Symptom                                                                       | Cause and fix                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A reorganisation (a branch moved) reaches a user on their next request        | The host reads each tenant, user and assignment scope once per request (`src/scope/request-scope.ts`) and never across requests. Nothing to clear: the request that was already running keeps its answer, the next one reads again.                                                                                                                               |
| The API stops at start with `DATABASE_POOL_MAX` or `BACKGROUND_WORKERS` named | The value is not a whole number from 1 to 100, or not `on` or `off`. Correct it, or remove it for the default.                                                                                                                                                                                                                                                    |
| Employment exits or sign-in events are not processed on a replica             | `BACKGROUND_WORKERS=off` is set there. Another replica must run the workers.                                                                                                                                                                                                                                                                                      |
| The log says refresh tokens "could not be ended at IAM"                       | IAM did not answer. The ended session keeps its token, and the session pass tries again every hour, on the replica that runs the workers.                                                                                                                                                                                                                         |
| The log says "Traces could not be sent"                                       | The collector did not answer within 3 seconds, or refused. Requests are not held up; the spans of that batch are lost. Check `OTEL_EXPORTER_OTLP_ENDPOINT` and the collector.                                                                                                                                                                                     |
| Expired command receipts pile up                                              | The receipt prune worker (`src/system/receipt-prune-worker.ts`) did not run: `BACKGROUND_WORKERS=off` or `RECEIPT_PRUNE_INTERVAL_MINUTES=0` on every replica, or the tenant list read failed (the log says so and the next pass reads again). A tenant that fails is logged by id as `Receipt pruning failed for tenant ...`; the other tenants are still pruned. `Receipt pruning stopped at its limit` on every pass: that tenant makes more receipts than `RECEIPT_PRUNE_MAX_PER_TENANT` lets go, so raise it. |
| A new tenant's sign-in events wait a few minutes                              | The workers keep the tenant list for 5 minutes. Wait, or restart the worker replica.                                                                                                                                                                                                                                                                              |
| `GET /auth/branches` gets slower as a user's branches grow                    | The host gives access `branchNameList` (`orgBranchNameList` in `src/branch-context.ts`), which reads all names in one org call. If the option is missing, access falls back to one read per branch. `branchNames` stays for the single-branch label.                                                                                                              |
| `GET /health` answers 503 `down` after the API ran well                       | The check pings one small probe pool (`HEALTH_POOL`, one connection) created at start-up and closed at shutdown. It opens its connection on the first call and reuses it. A 503 means the database did not answer within the probe timeout; the next call tries again on the same pool.                                                                           |
| `GET /health/live` answers 200 while `/health` answers 503                    | The API process is up and the database is not. `/health/live` checks nothing external, so use it for container health checks and `/health` for readiness.                                                                                                                                                                                                         |
| Uploads fail with `EACCES` under `/var/lib/loomtiq/files`                     | The volume was first filled by an image that ran as root, and this one runs as `node` (uid 1000). Once, with the API stopped, run the image as root with the same volume: `docker run --rm --user root -v <volume>:/var/lib/loomtiq/files <image> chown -R node:node /var/lib/loomtiq/files`. A new, empty volume needs nothing.                                  |
