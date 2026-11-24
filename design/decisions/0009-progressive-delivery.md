# ADR-0009: Progressive delivery in a shared multi-tenant deployment

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Builds on | [ADR-0007](0007-versioning-and-release.md) (build once, promote by digest); the shared multi-tenant deployment, with dedicated instances from the same artifacts |

## Context

Large product companies expose changes gradually and roll back automatically. loomtiq runs **one shared production deployment per edition** (the same image in each, configured for that edition), so at any moment every tenant on it runs the same binary. A per-tenant canary of a new binary is impossible without separate deployments. Our users are factories, so a bad release stops scanning, packing or shipping mid-shift.

## Decision

1. **Behaviour changes ship behind per-tenant feature flags, rolled out in rings:**

   | Ring | Who |
   | --- | --- |
   | 0 | Internal and demo tenants |
   | 1 | The pilot factory |
   | 2 | A few tenants |
   | 3 | Everyone |

   Each ring bakes for at least one full production shift plus 24 hours. Every flag has a kill switch.

   A flag has two parts:

   - Its **definition** (key, owner, expiry date, default) is declared in code in the owning module's flag registry. CI fails on an expired definition.
   - Its per-tenant **values** live in a namespace of `platform/settings` (tenant-scoped, effective-dated, audited).

   No new flag service is needed.
2. **Binary changes** go to the whole deployment, made safe by four rules:
   - schema changes use expand, migrate, contract in separate releases, so the old and new binaries both work during a rollout;
   - health-checked rollout with automatic rollback;
   - once hosting supports it, a **traffic-percentage canary**: a small share of requests on the new binary for a fixed time, rolled back automatically if the error budget burns ([operating model §4.1](../operating-model.md#41-service-level-objectives-slos-per-user-journey));
   - deploy windows that avoid factory shift starts and ends, and freezes before buyer shipment cut-offs. The platform team publishes the computed daily window from the active tenants' shift calendars.
3. **Dedicated instances** (one tenant per deployment, same artifacts) stay possible for clients who need them. They are the only way a tenant runs a different binary version. A per-tenant binary canary waits for cells ([operating model §8](../operating-model.md#8-deliberately-not-now)).
4. **Mobile** releases go out in rings per factory, through each client's distribution channel. The server's minimum-version setting stops a bad build from syncing; the fix ships as a higher version.

## Consequences

- Product changes must be built behind flags from the start, and flag clean-up becomes routine work (expired flags fail CI).
- The flag-off path must be tested as well as the flag-on path while the flag exists.
- Canary by traffic share needs a hosting decision (Kubernetes with a rollout controller, or similar). This is open question Q5 in the platform plan.

## Alternatives

| Option | Why not |
| --- | --- |
| A deployment per tenant for everyone | Operational cost grows with tenants; contradicts the shared multi-tenant default |
| A third-party flag service | `platform/settings` already provides tenant-scoped, audited, effective-dated values; a second system adds cost and a new dependency on the request path |
