# access

Sign-in, browser sessions, and permission grants for loomtiq. Postgres schema `access`.


Queries use `withScopedTransaction`. The client cannot set tenant, company, or branch. Before a grant is loaded, the server passes a corporate assignment so the wrapper can set `app.tenant_id`. Each stored assignment is resolved on its own, outside that read. The api passes `orgScopeResolver` from `@loomtiq/org`, which reads `org.branch.company_id`. `pendingOrgScopeResolver` remains the default only when a caller does not pass a resolver. It returns the branch id for a branch grant and does not expand company or corporate.

The development owner grant (role, permission grants, and corporate assignment) and an explicit branch switch go through `executeWrite` from `@loomtiq/write`, which audits them. Automatic re-derivation of the active branch is not an audit event. Record history stays deny-all because the audit authorizer cannot see the request.

The browser session cookie is a sealed `{ sessionId, tenantId, userId }`. Refresh and id tokens stay encrypted in `browser_session`. A refresh locks that row and rotates only when the locked expiry is still inside the lead. Sign-out is `POST /auth/logout`. Vite proxies `/auth` to the api so the cookie is on the web origin.

`NODE_ENV=development` grants the first user in a tenant the corporate role `owner` and the catalogue as it was at that moment. Later users are not granted it. Production does not.

`grantedKeysOf(tx, userId)` and `bootstrapOwnersOf(tx)` are small host-facing readers (HOST-2): the demo seed builds its write context from the signed-in owner's real grants, and finds that owner after the first development sign-in.

Integration tests use `@loomtiq/testing` and `createTestIssuer()`. Tokens are checked with `createLocalJWKSet(issuer.jwks())`.
