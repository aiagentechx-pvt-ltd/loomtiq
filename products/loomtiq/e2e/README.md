# Browser smoke test

Four Playwright tests against the running web app, API and IAM: sign in, choose a branch, open a master screen, and the lock after the idle limit. They answer one question: does the whole thing still start and work together? Rules and edge cases belong in the unit and database tests of the module.

## Run it

```bash
pnpm db:up && pnpm db:migrate   # once
cp .env.example .env            # once
pnpm e2e
```

`pnpm e2e` builds IAM, the API and the web app, starts them and runs the tests, in about two minutes. Servers that already run on ports 3100, 3000 and 4200 are used as they are, also when they are older than your code. The browser comes from `pnpm exec playwright install chromium`.

## What it does to your database

Use a development database only.

- It signs in as the user in `IAM_SEED_LOGIN_ID`. That ends your own session of that user.
- With no branch in the tenant it runs the [demo seed](../apps/api/README.md#demo-seed-and-reset). With one branch it adds `SMOKE-2`, "Second smoke branch", which stays.
- The last test sets the idle limit to one minute and puts it back at the end.

## Troubleshooting

| Symptom                                                             | Cause and fix                                                                                                                                |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Your sessions end or lock after one minute                          | A run was stopped before it put the idle limit back. Set the idle limit and the warning time again under Administration → Security settings. |
| `IAM_SEED_LOGIN_ID is not set`                                      | There is no `.env`, or Playwright was started without Nx, which reads that file. Run `pnpm e2e`.                                             |
| `This tenant already has items` or another refusal of the demo seed | The tenant has data and no branch. Run `pnpm demo:reset`, then `pnpm e2e`.                                                                   |
| A test fails                                                        | The trace is in `test-results/` at the repository root: `pnpm exec playwright show-trace <file>`.                                            |
