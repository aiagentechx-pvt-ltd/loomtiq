# Engineering standards

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Purpose | The rules every loomtiq pull request meets. Reviewers check them, and CI enforces as many as it can. Once accepted, they move into the root `AGENTS.md`. |

**Sources.** Each rule names where it comes from:

- **BASE**: the rules of the root `AGENTS.md` and the [technical plan](technical-plan.md), already built and enforced.
- **G1**: the first engineering guide (Node services).
- **G2**: the second engineering guide (NestJS projects).
- **NEW**: added by this plan.

The "Enforced today?" column says whether the repository already enforces the rule. "Add" means Phase 1 work.

## 1. Architecture and data

| Rule | Source | Enforced today? |
| --- | --- | --- |
| Tenant isolation is enforced by forced row-level security. Every table passes the two-tenant isolation suite. | BASE, G2 | Yes |
| One write path: every change is permission-checked, validated, audited and idempotent. | BASE; idempotency NEW ([ADR-0008](decisions/0008-idempotent-commands.md)) | Partly: no command idempotency yet |
| Money and quantities are decimal strings. A quantity travels with its unit, money with its currency. No JS `number`. | BASE, G1, G2 | Yes |
| A business date and an instant are separate. Domain code gets time from an injected clock. | BASE; clock rule G1/G2 | Partly: add the lint rule (§3) |
| Raw SQL only in reviewed `*.sql-escape.ts` files. | BASE | Yes |
| Tiers: platform never imports core or editions, core never imports editions, editions never import each other. A module is imported only through its `index.ts`. | BASE; tiers NEW ([ADR-0002](decisions/0002-tiers-platform-core-editions.md)) | Partly: add the tier tags |
| Nothing about an industry, country or client in core or platform code. Differences are packs, settings, flags or decision tables. | BASE (country); NEW (industry, client) | Partly |
| History never changes: forward-only, checksummed migrations; no deletes on masters; corrections are new documents. | BASE | Yes |
| Every hard-to-reverse choice gets an ADR in `design/decisions/`. | BASE, G1, G2 | Yes |
| Calls to external systems go through a connector in `platform/connect`: outbox, inbox deduplication, timeout, retry with jittered backoff, circuit breaker, dead-letter queue with replay, and nightly reconciliation. | G1, G2, BASE (D39) | Partly: connect is designed, not built |
| Every message consumer is idempotent, with bounded retries and a dead-letter queue. A message is acknowledged only after its work is committed. | G2 | Add |

## 2. TypeScript

| Rule | Source | Enforced today? |
| --- | --- | --- |
| `strict`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch` | G1, G2 | Yes |
| `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` repo-wide | G1, G2 | Only in iam and ui; add repo-wide |
| `useUnknownInCatchVariables` (on through `strict`); handle `unknown` errors explicitly | G1 | Yes |
| One pinned TypeScript version; `tsc --noEmit` is a blocking CI job | G1, G2 | Yes |
| No `@ts-ignore`. `@ts-expect-error` only with a description and an issue link | G2 | Add |

## 3. Lint and format

| Rule | Source | Enforced today? |
| --- | --- | --- |
| ESLint flat config with typescript-eslint `strictTypeChecked` and `stylisticTypeChecked`, `projectService: true` | G1, G2 | No (uses `strict`); add |
| `no-explicit-any`, `no-unsafe-*`, `no-floating-promises`, `no-misused-promises`, `switch-exhaustiveness-check`, `prefer-readonly` as errors | G1, G2 | Add |
| `strict-boolean-expressions` in `domain/**`, so a quantity of 0 is never treated as missing | G1, G2 | Add |
| In `domain/**`: ban `new Date()` and `Date.now()` (use the injected clock) and `parseFloat` (use decimal or quantity) | G1, G2 | Add |
| Ban `moment` and any second date, UUID or decimal library | G1, G2 | Add |
| `import/no-cycle`; Nx module boundaries with tier and runtime tags | G1, G2, BASE | Boundaries yes; cycles add |
| `sonarjs/cognitive-complexity` ≤ 15; `max-lines` 400 per file; `max-lines-per-function` 60; `max-depth` 3; at most 3 parameters on functions and methods (constructors exempt for dependency injection; see guide R6); `no-nested-ternary`; `no-non-null-assertion`; `id-denylist` for empty names (`data`, `tmp`, `obj`, `val`). These are the machine-checked rules of the [readability guide](readability-guide.md#which-rules-the-machine-checks) | G1, G2, NEW | Add. New code: errors from the first commit. Existing code: a shrinking baseline ([readability §4](readability.md#4-layer-1-what-ci-checks)) |
| knip (unused files, exports and dependencies) and jscpd (copy-paste) on changed projects | NEW | Add |
| The same checks run while code is written: editor, the AI tools' hooks (Claude Code, Cursor, Antigravity) and pre-commit ([AI-assisted development](ai-assisted-development.md#c5-hooks-the-machine-checks-every-file-as-it-is-written)) | NEW | Add |
| `eslint-plugin-security`; `n/no-process-env` outside `config/` | G1, G2 | Add |
| Every `eslint-disable` names the rule and a reason (`@eslint-community/eslint-comments/require-description`); no bare disables | G1 | Add |
| Test lint: no `.only` or `.skip` merged | G1, G2 | Add (Vitest plugin) |
| Screens use `platform/ui` only; no direct `antd` import; no `.ant-*` overrides | BASE | Yes |
| Prettier formats; ESLint checks for bugs, not style. One shared `.editorconfig`. | G1, G2 | Prettier yes; `.editorconfig` add |
| CI runs `eslint .` without `--fix`, as a blocking job | G2 | Yes |

The domain rules (from the guides):

```js
// eslint.config.mjs (addition)
{
  files: ['**/domain/**/*.ts'],
  rules: {
    'no-restricted-syntax': ['error',
      { selector: "NewExpression[callee.name='Date']", message: 'Use the injected Clock.' },
      { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: 'Use the injected Clock.' },
    ],
    'no-restricted-globals': ['error', { name: 'parseFloat', message: 'Use Decimal or Quantity.' }],
    '@typescript-eslint/switch-exhaustiveness-check': 'error',
    '@typescript-eslint/strict-boolean-expressions': 'error',
  },
}
```

## 4. Commits, branches and hooks

| Rule | Source | Enforced today? |
| --- | --- | --- |
| Every piece of work has an issue. It is claimed (assigned, set In progress) before work starts. Branch `feature/<issue>-<slug>`; PR title `#<issue>: …` | BASE | Yes |
| Conventional Commits, checked by commitlint in a husky `commit-msg` hook and in CI | G2 | Add |
| `.githooks/pre-commit` runs ESLint and Prettier on staged files (no husky or lint-staged: `pnpm install` sets `core.hooksPath`) | G1, G2 | Done (#767) |
| Trunk-based on `main`. Short-lived `release/x.y` only for stabilisation. No long-lived client, industry or environment branches | NEW ([ADR-0003](decisions/0003-editions-and-packs-on-main.md), [ADR-0007](decisions/0007-versioning-and-release.md)) | Today `develop` → `main`; change |
| One purpose per PR. Refactors go in their own PR, with no change in behaviour | BASE | Yes |
| **Two keys** on every PR: a code-owner approval and a readability approval, enforced by a GitHub ruleset ([readability programme](readability.md)) | NEW (Google readability) | Add (today one code-owner approval is needed) |
| The author has read every line of the diff and can explain it; the same bar applies whoever or whatever wrote the code. AI-written code is not labelled | NEW | Add a PR checkbox |
| CODEOWNERS per module; issue and PR templates | G1, BASE | Yes |
| No AI attribution lines in commits or PRs (owner's rule) | NEW | — |

## 5. Tests

| Rule | Source | Enforced today? |
| --- | --- | --- |
| Vitest. Unit tests next to the code. A bug fix starts with a failing test | BASE, G1, G2 | Yes |
| Coverage gate: 85% lines and 80% branches on platform and core, enforced in CI. Never lowered to merge | G1, G2 | Add |
| Integration tests on real PostgreSQL 16 through Testcontainers; the two-tenant isolation suite on every module | BASE, G1, G2 | Yes |
| Property-based tests (fast-check) for quantity, unit, money, rounding and allocation logic | G1, G2 | Add |
| Deterministic simulation tests for inventory posting, with seeded concurrency and fault injection ([inventory design §11](inventory-design.md#11-correctness-strategy)) | NEW | Add |
| Contract tests: zod contracts plus an OpenAPI drift check; consumer-driven contract tests for the mobile app's API | BASE (D19), G1, G2 | Drift check designed; add |
| Load tests with k6 against the performance budgets before every release | BASE (D25), NEW | Grid budget only; add API budgets |
| Golden datasets per industry, loaded through the import toolkit | G1, G2, NEW | Add |

## 6. Security

| Rule | Source | Enforced today? |
| --- | --- | --- |
| Deny by default: the auth guard is global, and open routes are marked `@Public()` with a reason. A CI check fails any unguarded controller | G2 | Add the CI check |
| Tenant and branch come from the session, never from the request body. A missing scope is a 400, never a wider query | G2 | Yes (session scope) |
| Validate every input at the edge with zod (requests, messages, file rows, scanned codes), with a size cap | G1, G2, BASE | Yes |
| Config validated at start-up; fail fast. No fallback defaults for hosts, users or secrets | G1, G2, BASE | Yes |
| Secrets only from the secret manager. Commit `.env.example` only. gitleaks before a push and in CI | G1, G2, BASE | gitleaks before a push and in CI |
| Explicit CORS allow-list per environment; never reflect origins with credentials. helmet and rate limiting on public endpoints | G1, G2 | Add / check |
| Logs: pino with a redaction list (token, password, authorization, cookie, card, email, phone). Never log whole payloads | G1, G2 | Check and add |
| Files: pre-signed upload with a content-type allow-list and size cap; magic-byte check and malware scan before use; private encrypted storage; workload identity, no static cloud keys | G2, BASE (D20) | Adapters yes; scan add |
| Security events (failed sign-ins, guard denials, permission changes) are logged with user, tenant and correlation ID, and alert on spikes | G2 | Add |
| Review checklist: OWASP ASVS 5.0 Level 2 for anything touching auth, tenants, files or payments | G1, G2 | Add |

**Vulnerability management** (G1, G2):

| Stage | Tool | Blocks merge when |
| --- | --- | --- |
| Dependencies | Renovate or Dependabot (grouped weekly), `pnpm audit` | High or critical with a fix available |
| Source (SAST) | Semgrep (OWASP, TypeScript, Node.js and React rules), on pull requests into `main` | Any finding |
| Secrets | gitleaks (before a push and in CI) | Any finding |
| Licences | `tools/licenses` policy (BASE) | Disallowed licence |
| Container images | Trivy | Critical CVE |
| Kubernetes manifests | kube-linter or Checkov | Root user, missing limits, literal secret |
| Running staging | OWASP ZAP baseline, weekly | Reported, does not block |
| Inventory | CycloneDX SBOM per image, signed with cosign | — |
| Build provenance | SLSA Build L2: signed provenance from the hosted CI platform ([operating model §5](operating-model.md#5-securing)) | Missing or unverifiable provenance blocks promotion |
| Repository hygiene | OpenSSF Scorecard in CI: actions and images pinned by hash, read-only default CI token, branch protection | A fall in Branch-Protection, Pinned-Dependencies, Token-Permissions or Dangerous-Workflow |

| Severity | Fix within |
| --- | --- |
| Critical, or in the CISA Known Exploited Vulnerabilities list | 7 days |
| High | 30 days |
| Medium | 90 days |
| Low | Next planned upgrade |

Every finding gets an issue with an owner and a due date. An exception needs a written risk acceptance with an expiry date.

## 7. Build, runtime and delivery

| Rule | Source | Enforced today? |
| --- | --- | --- |
| Node 24 LTS pinned in `.nvmrc`, `engines`, Dockerfile and CI; pnpm pinned through corepack | G1, G2, BASE | Yes |
| Image: multi-stage, `pnpm deploy --prod`, slim or distroless base pinned by digest, non-root user, tini, `HEALTHCHECK`, started with `node`, not a package manager | G1, G2 | Partly; check and add |
| Build once, promote the same digest through environments | BASE | Yes |
| CI actions and runner images pinned to a version or SHA, never `latest` or a moving branch | G1, G2 | Check and add |
| Kubernetes: resource requests and limits, `runAsNonRoot`, read-only root filesystem, dropped capabilities, startup, readiness and liveness probes that respond in seconds, a PodDisruptionBudget | G1, G2 | Add with the hosting decision |
| OpenTelemetry traces and metrics; a correlation ID through HTTP, outbox events and jobs | G1, G2, BASE (D26) | Check and add |
| On one machine, run one heavy job at a time (gate, integration run or build) | BASE | Yes |

## 8. Documentation

| Rule | Source | Enforced today? |
| --- | --- | --- |
| Each package and module has a README (what it does, what a host must provide, what is not built yet) and an `AGENTS.md` with its local rules | BASE | Yes |
| The root README covers setup, environment variables and an architecture sketch; `CHANGELOG.md` is generated by release-please | G1, G2 | CHANGELOG add |
| Comments say why, not what. No commented-out code. No TODO without an issue | G1, G2 | Yes |
| New modules, cross-module changes, table-shape changes and integrations start from the [design doc template](templates/design-doc.md), with a STRIDE section where it applies | NEW ([operating model §1](operating-model.md#1-deciding-what-to-build)) | Add |

## 9. API design

**Where these come from.** These are Google's API Improvement Proposals (AIPs), adapted to REST and JSON with zod contracts. Where an AIP conflicts with our ADRs, the ADR wins.

| Rule | Source | Our form |
| --- | --- | --- |
| Model resources, not RPC endpoints. Each module exposes a resource hierarchy with a few standard methods. | AIP-121 | `/v1/inventory/locations/{id}`, `/v1/inventory/lots/{id}` |
| Standard methods: Get, List, Create, Update, plus an "inactivate" in place of Delete (we never delete masters) | AIP-131 to 135; technical-plan D16 | `GET`, `GET` (list), `POST`, `PATCH`, `POST …/{id}/inactivate` |
| Commands that are not CRUD are custom methods named for the business action. AIP-136 writes them as `:verb`. We use a path segment instead, because Express and Fastify routing reads `:` as a route parameter. Static verb routes are declared before `{id}` routes, and IDs are UUIDs checked by a pipe, so they can't collide. | AIP-136 (adapted) | `POST /v1/inventory/movements/receive`, `…/movements/transfer`, `…/movements/{id}/reverse` |
| Every write carries `commandId` | [ADR-0008](decisions/0008-idempotent-commands.md) | Required field in every command contract |
| Optimistic concurrency with the record version | AIP-154 (etags) | `version` field; a mismatch returns the structured save conflict |
| Lists are paginated by an opaque cursor with a maximum page size; never by offset on large tables | AIP-158 | `pageSize` (default 50, max 500), `pageToken`, `nextPageToken` |
| Filtering and ordering use a small, documented grammar per list | AIP-160, AIP-132 | Only the fields named in the contract can be filtered |
| Long jobs (imports, big reports, bulk posts) return an operation to poll, never a request that hangs | AIP-151 | `POST …/import` returns `{ operationId }`; `GET /v1/operations/{id}` |
| Errors are structured, with a stable machine code and details; never a bare string | AIP-193 | `{ code: 'insufficient_stock', message, details }`; message text comes from the translation catalogue |
| Decimals as strings, instants as ISO 8601 UTC, business dates as `YYYY-MM-DD`, enumerated values as lowercase snake case | technical-plan D14, D35 | Enforced by the zod contract |
| Versioning by major version in the path; additive changes only within a version | [ADR-0007](decisions/0007-versioning-and-release.md) | `/v1/…` for every module route; OpenAPI drift check in CI. The OIDC sign-in routes (`/auth/login`, `/auth/callback`, `/auth/logout`) stay unversioned, because identity providers and the web proxy point at them |
| Every new or changed contract is reviewed by the owning module's API owner | Google API review | CODEOWNERS on `contracts/` |
