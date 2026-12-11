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
4. Run `pnpm demo:seed -- --yes` (or `pnpm demo:seed` and confirm). The seed finds that owner; pass `--tenant-id` and `--user-id` to override. It refuses when the tenant already has items. It makes three suppliers and three confirmed purchase orders. The first two have expected receipts, arriving today and tomorrow at the demo branch. The third, for the second supplier, has open lines and no expected receipt. The dates count from the day the seed runs, at the branch's time zone, and are written once. It also makes five working roles (receiving clerk, quality inspector, storekeeper, gate guard, buyer), each with only the permissions its step needs. It makes no users and no passwords: add people on the Users screen and give them a role. `src/demo/sample-purchase-orders.csv` is a purchase-order file for the buyer to upload: its suppliers and item codes are the seeded ones. The seeding user needs the key that saves roles (`access.roles.save`).
5. Sign in again (or reload); the branch is now there.

`pnpm demo:reset` cannot start IAM or sign in for you; it prints the remaining steps.

## Logs

The API writes JSON logs to stdout, one line per response with `request_id`, `tenant_id`, `user_id`, `method`, `path` (no query string), `status` and `duration_ms`. Every response has an `X-Request-Id` header: send one (8 to 128 letters, digits, `.`, `_` or `-`) to follow your own request, otherwise the API makes one. Quote it when reporting a problem and search the logs for `request_id`.
