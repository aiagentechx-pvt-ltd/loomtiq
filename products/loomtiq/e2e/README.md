# Browser smoke test

Four Playwright tests against the running web app, API and IAM: sign in, choose a branch, open a master screen, and the lock after the idle limit. They answer one question: does the whole thing still start and work together? Rules and edge cases belong in the unit and database tests of the module.

## Run it

```bash
pnpm db:up && pnpm db:migrate   # once
cp .env.example .env            # once
pnpm e2e
```

`pnpm e2e` builds IAM, the API and the web app, starts them and runs the tests, in about two minutes. Servers that already run on ports 3100, 3000 and 4200 are used as they are, also when they are older than your code. The browser comes from `pnpm exec playwright install chromium`.

CI runs it on each pull request into `main`, and by hand from the Actions tab (`.github/workflows/e2e.yml`). The traces of failed attempts are kept for 7 days, under Artifacts on the page of the run.

## What it does to your database

It runs on databases on your own machine only, and stops when `DATABASE_URL` or `IAM_DATABASE_URL` names another host. It cannot see which database a server that already runs is using.

- It signs in as the user in `IAM_SEED_LOGIN_ID`. That ends your own session of that user.
- With no branch in the tenant it runs the [demo seed](../apps/api/README.md#demo-seed-and-reset). With one branch it adds `SMOKE-2`, "Second smoke branch", which stays. If you deactivated that branch, it is made active again.
- It chooses the other branch in the top bar, so your next sign-in opens that one. A user with no default branch gets one.
- The last test sets the idle limit to one minute and puts it back at the end.

## Add a test

- `src/smoke.spec.ts` holds the tests. Each one signs in for itself, because a new sign-in ends the one before it.
- `src/prepare.setup.ts` runs first and leaves a tenant with two branches.
- `src/app.ts` signs in and calls the API as the person on the page; `src/idle-limit.ts` changes the idle limit.

Add one only for something that breaks when the parts do not fit together.

## Troubleshooting

| Symptom                                                             | Cause and fix                                                                                                                                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your sessions end or lock after one minute                          | A run was killed before it put the idle limit back. Run `pnpm e2e` again: it sets both values to the default. If you had your own, set them under Administration → Security settings. |
| A test shows old behaviour                                          | A killed run can leave its servers running, and the next run uses them. Stop what listens on ports 3100, 3000 and 4200.                                                               |
| `IAM_SEED_LOGIN_ID is not set`                                      | There is no `.env`, or Playwright was started without Nx, which reads that file. Run `pnpm e2e`.                                                                                      |
| `This tenant already has items` or another refusal of the demo seed | The tenant has data and no branch. Run `pnpm demo:reset`, then `pnpm e2e`.                                                                                                            |
| A test fails                                                        | The trace is in `test-results/` at the repository root: `pnpm exec playwright show-trace <file>`.                                                                                     |
