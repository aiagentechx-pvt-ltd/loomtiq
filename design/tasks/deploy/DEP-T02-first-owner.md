# DEP-T02: Create the first owner in production

| Field | Value |
| --- | --- |
| Module | `platform/iam` (a one-time command) and the API host's wiring of `core/access` (`products/loomtiq/apps/api/src/app.module.ts`, `env`) |
| Goal | On a new production install, an operator creates the first customer and its first login once, and that person becomes the owner at first sign-in. Today both steps run only in development, so a deployed install has nobody who can sign in |
| Contract | None |
| Generator | None |
| Copy this | `platform/iam/src/seed.ts` (`seedDevIdentity`); `platform/iam/src/migrate.ts` (a one-shot command with its own entry point); `provisionLogin` in `platform/iam/src/login.ts` |
| Depends on | Nothing |
| Size | Small to medium: about 220 lines. **Stop rule: past 350, stop and tell the planner** |

**Design decisions**
1. **IAM command.**
   - Add `platform/iam/src/provision-first-owner.ts` with its own `main`, built to `dist/provision-first-owner.js` (check the IAM build includes it).
   - It reads `IAM_FIRST_OWNER_LOGIN_ID`, `IAM_FIRST_OWNER_PASSWORD`, `IAM_FIRST_OWNER_ORG_SLUG`, `IAM_FIRST_OWNER_ORG_NAME` and `IAM_FIRST_OWNER_HOSTS`, validated with zod with the same rules as the seed schema in `env.ts`. **Reuse that schema; don't copy it.**
   - It creates the organisation, its hosts and the login.
   - **The password is temporary:** `mustChange: true`, expiring in 72 hours. The owner sets their own at first sign-in.
2. **Once only.** If the organisation already has any login, the command changes nothing. It exits with code 1 and the message "<slug> already has logins; the first owner is created only once." It never resets a password.
3. **Shared code.** The organisation, hosts and login steps of `seedDevIdentity` move to one function, which both the seed and the command call. The seed's behaviour and tests stay unchanged; the seed still uses a normal password.
4. **Output.** The command prints the organisation slug and the login id. **It never prints the password.**
5. **Access in the API.** `bootstrapOwner` is today `env.NODE_ENV === 'development'`.
   - Change it to `env.NODE_ENV === 'development' || env.ACCESS_BOOTSTRAP_OWNER === 'true'`, with `ACCESS_BOOTSTRAP_OWNER` added to the API's env schema as an optional `'true' | 'false'`, default `'false'`.
   - The safety rule in `core/access/application/grants.ts` is unchanged: only while the tenant has exactly one user and that user has no role.
   - Document that the operator sets it for the first sign-in and removes it afterwards.
6. **Never weaken a control** (rule 10). The existing refusals stay, including `BootstrapNotNeeded`.

**Files:**
- Create `platform/iam/src/provision-first-owner.ts`, `platform/iam/src/provision-first-owner.integration.spec.ts` and an API env test.
- Change `platform/iam/src/seed.ts` (it uses the shared function), the shared function's file, `platform/iam/src/env.ts` (export the seed schema's rules for reuse), the IAM build config if needed, `products/loomtiq/apps/api/src/app.module.ts`, the API env schema file, `.env.example` (both new variables with empty values and a comment), and `platform/iam/README.md` plus the API README (a "First install" section: the three steps).

**Acceptance criteria and tests** (`DEP-T02 TC<n>`)
- **TC1** (integration, IAM) On an empty IAM database, the command creates the organisation, its hosts and one login. The login must change its password at first sign-in, and the stored password is not the plain text.
- **TC2** (integration, IAM) Run twice: the second run exits with code 1, names the slug, and changes nothing.
- **TC3** (unit) Invalid values (a bad slug, a password under 8 characters, a missing login id) are refused, naming each variable. The output never contains the password.
- **TC4** (existing) The development seed's tests pass unchanged.
- **TC5** (unit, API) With `NODE_ENV=production` and no `ACCESS_BOOTSTRAP_OWNER`, `bootstrapOwner` is false. With `'true'` it is true. Any other value is refused at start, naming the variable.
- **TC6** (existing) `core/access` bootstrap tests pass unchanged; the one-user-no-role rule still refuses a second user.
- **TC7** (manual) Lint, typecheck and test for `platform-iam` (check the name), `loomtiq-api` and `core-access`; the integration tests of `platform-iam` and `core-access` with `--skip-nx-cache`; `pnpm readability:knip-jscpd`; `node tools/readability/check-baselines.mjs`.

**Out of scope:** self-service sign-up, inviting more users (the Users screen does that), single sign-on, the infra repository.
