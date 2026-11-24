# ADR-0019: Plan entitlements in `platform/entitlements`

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026 |
| Amends | Makes the packaging of editions enforceable. Touches [technical plan](../technical-plan.md) D8 (identity) and D9 (authorisation) |

## Context

Each customer buys a plan from the platform operator. The plan sets three things:

- **named users:** how many people may hold an active login;
- **modules:** which parts of the product the customer may use;
- **sites:** how many active branches or plants the customer may run.

Without enforcement an administrator can create any number of users, every module is offered to every customer, and branches have no limit. The flow "HR records an employee and asks for access, an administrator gives it, a login is created" must stop at the plan's limits. Every product on the platform needs the same rules, so they can't live inside one product's modules.

Four constraints shape the design:

1. **Platform code never imports a product or a core module.** A platform package can't know module names or read the access tables.
2. **Counting must be exact under concurrency.** Two administrators giving access at the same moment must not both take the last seat.
3. **The customer can't raise its own limits.** The tenant administrator reads the plan. Only the platform operator changes it.
4. **Identity stays identity only** (D8). The identity service holds logins, not commercial terms.

## Decision

1. **A new platform package, `platform/entitlements` (`@loomtiq/entitlements`).** It stores one entitlement per tenant and product. It answers two questions: is a feature in the plan, and can one more unit of a resource be allocated? It never imports a product.
2. **Features and resources are opaque keys.**
   - An entitlement holds a set of feature keys.
   - It holds limits per resource kind, such as `named-user` and `site`.
   - A resource kind with no limit is unlimited, so field and occasional users can stay bundled.
   - Each product maps its own modules to feature keys, beside its permission catalogue.
3. **The entitlement is a snapshot, not a pointer to a price list.** The operator keeps a catalogue of plans. Applying a plan to a customer copies the plan code, features, limits and validity dates into the customer's entitlement. Changing the catalogue later never changes an existing customer silently.
4. **Seats are counted by a ledger the package owns.**
   - `entitlement.allocation` holds one row per unit in use: resource kind, subject reference (for example the user ID), allocated at, and released at.
   - The product reserves and releases units inside its own write transaction: giving access reserves a `named-user`, deactivating a user releases it, and creating or reactivating a branch reserves a `site`.
   - The reservation locks the tenant's entitlement row, counts open allocations and refuses past the limit. It commits or rolls back with the product's change, so two administrators can never share the last seat.
   - The package never reads product tables.
5. **Refusals are coded and plain.**
   - Past a limit the write is refused with a coded error that names the limit and the count in use.
   - A smaller plan never removes existing access. It blocks new allocations until usage falls below the new limit.
   - A request to a module outside the plan is refused at the API guard with its own coded error, and the module is hidden from the menu. Hiding alone is not enough: an unauthorised module is refused as well as hidden.
6. **Only the platform operator writes entitlements.**
   - The write is an operator command, run from a command-line tool at first. A commercial system can call the same command later.
   - It goes through the write path with an operator principal, so it is validated and audited like any other change (root rule 2). The audit names the operator.
   - Tenant users have no permission key and no route that writes an entitlement.
   - Tenant administrators get a read-only "Plan and usage" panel: features, limits, units in use and validity dates.
7. **Tables follow the repository rules.** They have `tenant_id`, forced row-level security and the standard columns, and they pass the two-tenant isolation suite. Allocations are never deleted: a release sets `released_at`.

## Commercial decisions

These were settled when the decision was taken. The design supports other answers if the commercial terms change.

| # | Question | Decision |
| --- | --- | --- |
| E1 | What happens when a plan expires or is suspended? | Block new users and sites. Sign-in and existing work continue, and a banner tells administrators |
| E2 | Does a person with access at two branches use one named-user seat? | Yes. A seat belongs to a person, not to a branch |
| E3 | What counts as a site? | Every active branch |
| E4 | Is there a grace margin above the limit? | No. The limit is exact |

## Consequences

- A concurrency test proves that 20 parallel reservations against a limit of 10 succeed exactly 10 times.
- The site limit is enforced in the org module, and the module limit in the access guard and menu ([ADR-0020](0020-menu-model.md)).
- Every later product registers its feature map and resource kinds. None writes its own plan logic.

## Alternatives considered

- **Entitlements in the identity service.** Rejected. It has its own database, so a seat reservation couldn't share a transaction with the product's write, and two administrators could take the last seat. It would also put commercial terms into the identity service.
- **Entitlements inside the access module.** Rejected. The next product would copy the logic, and the feature and seat rules would drift apart.
- **Counting live rows (active users, active branches) instead of a ledger.** Rejected. The platform package would have to read product tables, which breaks the platform boundary, and a range lock on product tables is more fragile than one lock on the entitlement row.
- **Limits enforced only in the user interface.** Rejected. An API call would bypass them.

## References

- [ADR-0017](0017-effective-dated-org-hierarchy.md), for the branch as a unit
