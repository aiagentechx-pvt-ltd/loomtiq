# ADR-0022: The branch step after sign-in lives in the product, not in the identity service

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026 |
| Replaces | The identity-service branch step of the first API contract: a `chooseBranch` answer with a branch ticket and a list, and a `POST /api/auth/sign-in/branch` route. Builds on the branch held per browser tab |
| Builds on | [Technical plan](../technical-plan.md) D8 (identity) |

## Context

The first API contract put the choice of a branch inside the identity service's sign-in: after the password it would answer with a branch ticket and a list, and a second route would complete the sign-in. Whether that step belonged to the identity service or to the product was left open.

The branch is now held per browser tab: the tab sends a branch header on every call, and the API resolves each request against that branch. With no header the API uses the default rule: the last branch used, then the user's configured default, then the next authorised branch.

## Decision

The branch step lives in the product.

1. **The identity service stays product-neutral.** It is shared by every product and doesn't know branches. Its `sign-in/branch` route and branch ticket are withdrawn and are not built.
2. **The chooser is a web-app screen after the callback.** It appears only when the branch is unclear: the user has several authorised branches and the default rule resolves none (no last used, no configured default). With one authorised branch, or a resolved default, the web app goes straight in. A user with no branch gets the no-branch screen.
3. **Choosing sets that tab's branch** through the existing header. There is no session-wide choice.
4. **The web app decides from `GET /auth/branches`**: the user's authorised branches, with `isDefault` on the one the default rule resolves.

## Consequences

- The identity service's sign-in has two steps only: the password, and the forced change of a temporary password. A multi-factor step keeps its place in the contract and is not built.
- A product route, `GET /auth/branches`, lists the branches the user may work in. The org module supplies each branch's code and name through a port the API host builds, as it does for the auth context route.
- On a first sign-in the stored "last used" branch is only the default rule's own fallback, so it isn't reported as a default. A user with several branches and no configured default sees the chooser once, and their choice is recorded as last used.
- The chooser screen is built against `GET /auth/branches` and the existing header, not against an identity-service route.

## Alternatives considered

- **Keep the branch step in the identity service.** Rejected: it would need the product's branches, and a session-wide choice would contradict the branch per tab.
- **Always show the chooser to users with several branches.** Rejected: most users have a last used or configured default, and the chooser would add a click to every sign-in.
