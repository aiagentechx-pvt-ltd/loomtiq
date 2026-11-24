# platform/auth

OIDC Authorization Code + PKCE client and the permission catalogue. Products store users, roles, and grants. This package does not.

The issuer is `${IAM_BASE_URL}/api/auth`. The public client is `loomtiq-web` (PKCE S256, no secret). Authorize and token requests send `resource` = `IAM_API_AUDIENCE`. Access tokens are checked for `iss`, `aud`, `exp`, `sub`, and `tenant_id`. `tenant_id` is the organisation id. Verification accepts only EdDSA. A token that carries `role`, `roles`, `permission`, `permissions`, `branch`, or `company` is rejected. Production loads keys with `createRemoteJWKSet` from `{issuer}/jwks`. Tests pass `createLocalJWKSet`.

`VerifiedAuthContext`, `ScopeResolver`, and `withScopedTransaction` live in `@loomtiq/tenancy`. This package does not declare them again.

| Code     | HTTP | When                                               |
| -------- | ---- | -------------------------------------------------- |
| AUTH-001 | 401  | No session or bearer token                         |
| AUTH-002 | 401  | Token failed `iss`, `aud`, `exp`, or signature     |
| AUTH-003 | 401  | `sub`, `tenant_id`, or `login_id` is missing       |
| AUTH-004 | 403  | Token organisation does not match the stored user  |
| AUTH-005 | 403  | The role for the active scope lacks the permission |
| AUTH-006 | 403  | Branch or company is outside the resolver's sets   |
| AUTH-007 | 401  | Session ended, or the refresh grant was rejected   |
| AUTH-008 | 400  | Callback state or nonce was rejected               |
| AUTH-009 | 502  | Discovery or the token endpoint failed             |
