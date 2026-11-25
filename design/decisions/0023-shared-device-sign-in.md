# ADR-0023: Shared-device sign-in: enrolled devices, badge and PIN

| | |
| --- | --- |
| Status | Accepted by the owner and the CTO office (F-D1), 25 Nov 2026 |
| Builds on | [ADR-0005](0005-native-expo-field-app.md) (the field app; "shared-device badge and PIN sign-in" is listed there but not designed), [ADR-0008](0008-idempotent-commands.md), [ADR-0010](0010-enterprise-identity.md) (floor users keep badge and PIN; external identities are linked), [ADR-0022](0022-branch-step-in-the-product.md) |
| Design | AUTH-04 "floor device sign-in" in the approved screen design (scan a badge, or tap an ID card, or type an employee ID and PIN; recent people on this device; signed out after idle) |

## Context

Floor workers share rugged Android handhelds at a gate, a store or a line. They have no email and often no password they remember, and they sign in many times a shift. ADR-0005 promises badge and PIN sign-in through `platform/iam`, and ADR-0010 keeps floor users out of identity-provider federation. Nothing yet says what a badge holds, how a PIN is checked, which devices may offer it, or what happens offline.

Today `platform/iam` signs people in with an employee code and password (`employee-code-login.ts`), with hashing (`password-hash.ts`), attempt throttling (`sign-in-attempts.ts`), unlock by an administrator (`unlock.ts`) and per-tenant policy values (`policy.ts`, `policy-values.ts`). It has one OIDC client, the web app (`ensure-client.ts`). better-auth has no badge or PIN plugin.

## Decision

1. **Only enrolled devices offer badge and PIN.** An administrator enrols a device to a tenant and a branch (and optionally a location such as a gate). Enrolment gives the device its own credential, stored in the device's secure storage. Devices are listed, and can be revoked one by one; a revoked device can't start a session. A device that isn't enrolled offers only the normal employee-code and password sign-in.
2. **The app is an OIDC native public client** of `platform/iam`: authorisation code with PKCE, a custom-scheme redirect, refresh-token rotation, tokens in secure storage. Badge and PIN are a sign-in method inside IAM, like the employee-code login, not a second identity system.
3. **A badge holds an unguessable token, never the employee code.** IAM issues a badge token per person (random, at least 128 bits), stores only its hash, and prints it as a QR code (or writes it to an NFC card). A lost badge is revoked and reissued; the old token stops working at once. The employee code alone never signs anyone in.
4. **The PIN is the second factor.** Badge plus PIN, or employee code plus PIN when the badge is missing. The PIN is hashed with the same scheme as passwords, throttled by the same attempt counter, and locked and unlocked the same way (`sign-in-attempts.ts`, `unlock.ts`). A person sets their PIN at first sign-in; an administrator or supervisor can reset it, and that is audited.
5. **One person per device at a time.** Signing in ends the previous person's session on that device. Sessions end after an idle time and an absolute time. The session and the audit record carry the device id.
6. **Online only in the first version.** A PIN is checked by IAM, never on the device, so no PIN verifier is ever cached on a handheld. Offline sign-in is a separate decision, if the floor needs it.
7. **Queued work stays its author's.** Work captured while the network is down stays in the device's command queue (ADR-0005). Each queued command records who captured it. When the network returns, the device sends it under the **device credential**, and the server accepts it only if the captured-by person is active, was signed in on that device when it was captured, and may do that work; it is audited as the captured-by person's, with the device id. So a command is never posted as the next person's, and the next person's work isn't blocked by someone else's sign-out. When a signed-out person's commands are rejected, they wait on the device until that person, or a supervisor, resolves them (ADR-0005 §4); the next person sees only that the device has work waiting for someone else, not its contents.
8. **"Recent on this device" is configurable,** because it shows names on a shared screen. When it is on, the device keeps only display names and a person id, never a credential, and a tap still asks for the PIN.
9. **Every rule above that differs by client is policy, not code.** New IAM policy values, per tenant, with defaults and limits like the existing ones: PIN length; shared-device idle minutes and absolute hours; whether the recent list is shown and how many; whether employee code plus PIN is allowed without a badge; the badge's lifetime.
10. **One credential model.** Password, badge token and PIN are credentials of one IAM identity. The identity also records where it came from (local, or later a federated provider or SCIM, ADR-0010), so ADR-0010 can add external links without moving floor users.

## Consequences

- `platform/iam` gains: device enrolment and revocation, a native client, badge-token issue and revocation, PIN set and reset, the badge-and-PIN sign-in endpoint, and the new policy values. Each is its own task.
- Badge printing needs a print path (a label template and a printer); it is planned with the floor app's printing, not here.
- The sign-in screen's languages come from the tenant's configuration and the translation catalogue (which moves to a universal package first, ADR-0005).
- Two flows have no network fallback in the first version: sign-in and PIN change. The floor must have coverage where people sign in.

## Alternatives

| Option | Why not |
| --- | --- |
| Badge holds the employee code | Employee codes are printed on payslips and lists, so a badge is easy to copy, and can't be revoked without changing the code |
| Badge alone, no PIN | Anyone who picks up a badge is that person, and every post they make is audited as theirs |
| Verify the PIN on the device, to allow offline sign-in | A cached verifier on a shared, often lost device can be brute-forced off-line; a 4–6 digit PIN space is small |
| Any device, no enrolment | Badge and PIN would work from any phone that installs the app, so a stolen badge plus a shoulder-surfed PIN works anywhere |
| A separate floor identity store | Two identity systems to secure, audit and keep in step |
