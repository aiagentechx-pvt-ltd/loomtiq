# ADR-0023: Shared-device sign-in: enrolled devices, badge and PIN

| | |
| --- | --- |
| Status | Accepted by the owner and the CTO office (F-D1), 25 Nov 2026. **Amendment A1 (in-app sign-in through the authorisation code flow) accepted by the owner and the CTO office, 22 Dec 2026**. **Amendment A2 (a lost refresh answer) accepted by the owner, 21 Dec 2026** |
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

## Amendment A1, proposed 17 Dec 2026: how an in-app floor sign-in ends in OIDC tokens

Status: **Accepted by the owner and the CTO office, 22 Dec 2026**, with A1.6 below. Proposed by the product owner on 17 Dec 2026.

**Context.** Decision 2 makes the app an OIDC native public client: authorisation code with PKCE. Today an IAM sign-in endpoint ends in `setSessionCookie`, and the OAuth provider's hooks then finish the pending authorisation request. That works when a browser carries the request. The F05a password route uses the system browser for this. A badge scan (camera or DataWedge keystrokes), an NFC tap and a PIN pad are native screens: the IAM page cannot read the camera, the handheld's scanner or the NFC reader.

**A1.1 The authorisation code flow stays the only way to get tokens.** The app starts an authorisation request (PKCE, `client_id` of the native client, its custom-scheme redirect) with a plain HTTP request, not a browser. It does not follow the redirect to the sign-in page. It keeps the authorisation request's state as IAM returns it.

**A1.2 One new IAM sign-in endpoint for floor devices,** beside `/sign-in/employee-code`: `POST /api/auth/sign-in/floor`, body = device credential + (badge token **or** employee code) + PIN + the authorisation request's state. It:
- refuses a device that is not enrolled or is revoked;
- applies the policy that allows employee code + PIN;
- checks the PIN with the password hash and the attempt counter (decision 4);
- ends the previous person's session on that device (decision 5).

Like the employee-code endpoint, it ends in `setSessionCookie`, so the provider's hooks finish the authorisation request. The answer is the redirect to the custom scheme with the code, which the app exchanges with the PKCE verifier at the token endpoint. No new grant type, no token minted outside the provider, and no long-lived secret beyond the device credential.

**A1.3 The device credential is not a client secret.** The app stays a public client. The device credential only proves an enrolled device to the floor endpoint. It is sent over TLS and stored hashed in IAM. Revoking the device stops the endpoint at once. It never authenticates the token endpoint.

**A1.4 Spike before building.** Confirm with the installed better-auth OAuth provider that:
- an authorisation request started without a browser can be completed by a sign-in that carries its state;
- the redirect with the code comes back to a non-browser caller.

If either fails, fall back to the system browser on an IAM page that takes the badge token and PIN as typed fields (a DataWedge scan types into a focused field), with the camera and NFC readers in the app handing the token over by deep link. The fallback needs its own amendment.

**A1.5 Spike result, 17 Dec 2026 (IAM-SP1, #609): the default holds; the fallback is not needed.**
- With the installed provider, a plain authorise request (PKCE, no cookies, no browser `Accept`) answers 200 JSON whose `url` carries the signed request (`sig`, the original `state`).
- A sign-in that posts that signed query as `oauth_query` answers 200 JSON whose `url` is the custom-scheme redirect with the `code` and the original `state`.
- The code exchanges for tokens with the PKCE verifier. A wrong verifier, a reused code and a changed state (`invalid_signature`) are refused.
- The floor endpoint must require a non-empty signed query: without one, a sign-in answers a session and no code.
- `platform/iam/src/floor-flow-spike.integration.spec.ts` keeps this as a regression test against provider upgrades. React Native `fetch` is checked in KIT-02.

**Alternatives.**

| Option | Why not |
| --- | --- |
| A custom grant (`grant_type=floor`) at the token endpoint | A second token path outside the provider, to secure and keep in step |
| IAM page in the system browser, camera and NFC in the page | The page cannot reach the handheld's scanner or NFC reader; a browser per sign-in is slow on a shared device |
| Mint tokens in the API host | Moves identity out of IAM (decision 10) |


**A1.6 What the badge holds (owner, 22 Dec 2026).** The badge carries the person's employee code, in most sites as a QR code that the handheld scans with its camera or scanner. The employee code is not a secret: the PIN is what proves the person, so the PIN limits and lock-out of IAM apply to every floor sign-in. NFC or RFID cards come later, depending on the client's card types; a card then gives the same employee code, or a card number that IAM maps to it. The floor endpoint's "badge token" in A1.2 is therefore the employee code read from the badge.

## Amendment A2, 21 Dec 2026: a lost refresh answer does not sign the person out

Status: **Accepted by the owner, 21 Dec 2026.** It qualifies "refresh-token rotation" in decision 2.

- **For the field app only,** a rotated refresh token sent again within 60 seconds of its use gets the same answer again. Before this, the old token was refused and every session of that person in the app ended, although the app had only lost the answer on the way.
- Every other client stays strict: the old token is refused at once and the family ends. So does the field app after the 60 seconds.
- Sign-out closes the window of that sign-in first, and fails if it cannot. A revoked user or an ended device session has no tokens left to repeat. The person's other devices keep their own window.
- **One case still ends the person's other field devices, as before:** the app lost a refresh answer and the person signs out before the app tries again. The app then sends the old token, and the provider ends the whole family.
- **Accepted risk:** inside 60 seconds of a refresh, a stolen old refresh token returns the current tokens, and this does not end the family, so nothing shows the theft at that moment.

