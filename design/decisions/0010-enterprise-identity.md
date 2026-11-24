# ADR-0010: Enterprise identity: SSO federation and SCIM provisioning in `platform/iam`

| | |
| --- | --- |
| Status | Proposed, 24 Nov 2026 |
| Builds on | [Technical plan](../technical-plan.md) D8 (an OIDC IAM with its own database; roles stay in the product) |

## Context

The IAM signs people in with an employee code and password, and floor workers will use badge and PIN on shared devices ([ADR-0005](0005-native-expo-field-app.md)). Larger apparel groups, and the brands that audit them, expect office users to sign in through the company's own identity provider. They also expect accounts to be created and removed automatically when people join or leave. Retrofitting this after go-live means re-linking every existing user account.

## Decision

1. `platform/iam` supports, per tenant:
   - **SSO federation**: OIDC and SAML 2.0 identity providers;
   - **domain-based routing** on the sign-in page;
   - an option to **require SSO** for office users.
2. **SCIM 2.0** user and group provisioning per tenant. SCIM creates, updates and deactivates IAM identities, linked to employees. Groups map to roles **in the product**, because roles stay out of IAM (D8).
3. **Floor users** keep badge and PIN on shared devices. They do not need an identity-provider account.
4. Every identity stores where it came from (local, a federated identity provider, or SCIM) and its external ID. Linking or unlinking is audited.
5. Per-tenant **audit-log export** and **data export and deletion** are part of the same enterprise-readiness milestone (Phase 4).

## Consequences

- **How it would be built.** The IAM uses better-auth 1.7.13 with the oauth-provider plugin; core better-auth ships no SSO or SCIM plugin. The official add-ons `@better-auth/sso` and `@better-auth/scim` exist (both 1.7.27 on npm, 24 Nov 2026), so this is plugin adoption, not a from-scratch build. Three things are **not yet verified**: SAML 2.0 coverage, how the add-ons work with the oauth-provider and employee-code login, and the version alignment with the pinned 1.7.13. A spike in Phase 1 confirms them before this ADR is accepted.
- The IAM identity model gains an external-identity link table from the start, before any user exists.
- Account recovery and the single-session rules must work for federated users, whose credentials we do not hold.
- Supplier-audit questionnaires (SSO, provisioning, audit export) can be answered "yes" at the pilot.

## Alternatives

| Option | Why not |
| --- | --- |
| Add SSO later | Linking existing users later is risky. Brand audits ask for it at onboarding. |
| A hosted identity provider for everything | A recurring per-user cost for floor workers, and decision D8 chose an IAM that we run. Federation gives enterprises their own provider without moving floor users. |
