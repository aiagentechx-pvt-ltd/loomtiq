# loomtiq API

NestJS host that wires the product modules.

## Demo seed and reset

Prepares one demo tenant for the receiving → inspection flow.

1. `pnpm demo:reset` (or `pnpm db:reset:native` then `pnpm db:migrate`). This drops and recreates both the app and the IAM databases, then migrates.
2. Start IAM: `pnpm serve:iam`. It creates the demo login from `IAM_SEED_*`.
3. Start the API: `pnpm serve:api`. Sign in once as the demo user. In development the first user becomes the bootstrap owner with every grantable key.
4. Run `pnpm demo:seed -- --yes` (or `pnpm demo:seed` and confirm). The seed finds that owner; pass `--tenant-id` and `--user-id` to override. It refuses when the tenant already has items.
5. Sign in again (or reload); the branch is now there.

`pnpm demo:reset` cannot start IAM or sign in for you; it prints the remaining steps.
